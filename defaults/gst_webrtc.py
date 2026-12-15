#Most of the code here is adapted from https://gitlab.freedesktop.org/gstreamer/gstreamer/-/blob/main/subprojects/gst-examples/webrtc/sendrecv/gst/webrtc_sendrecv.py
#Code for setting up pipelinesrc and audio pipeline is from https://github.com/marissa999/decky-recorder

# bc250: the system python that runs this file has no aiohttp, so this uses a tiny stdlib WebSocket
# server instead (one client: the Discord tab's getDisplayMedia shim in webrtc_client.js).
import asyncio
import base64
import hashlib
import json
import struct
from logging import getLogger, basicConfig, INFO
from gi import require_version # type: ignore
from subprocess import getoutput

log = getLogger("webrtc")
basicConfig(level=INFO)

def _ensure_nice_plugin():
    """webrtcbin needs libnice's GStreamer plugin (nicesrc/nicesink). SteamOS/Bazzite ship libnice but
    not that plugin; borrow it from an installed Flatpak runtime (it only links against libnice and
    GStreamer core, which the system has) via a private plugin dir + registry."""
    import glob
    import os
    import tempfile
    system = glob.glob("/usr/lib*/gstreamer-1.0/libgstnice.so") + glob.glob("/usr/lib/*/gstreamer-1.0/libgstnice.so")
    bundled = [p for p in (os.environ.get("GST_PLUGIN_PATH") or "").split(":") if p and glob.glob(os.path.join(p, "libgstnice.so"))]
    if system or bundled:
        return
    found = sorted(
        glob.glob("/var/lib/flatpak/runtime/org.freedesktop.Platform/x86_64/*/active/files/lib/x86_64-linux-gnu/gstreamer-1.0/libgstnice.so")
        + glob.glob(os.path.expanduser("~/.local/share/flatpak/runtime/org.freedesktop.Platform/x86_64/*/active/files/lib/x86_64-linux-gnu/gstreamer-1.0/libgstnice.so")),
        reverse=True,
    )
    if not found:
        log.error("libgstnice.so not found: screen sharing (webrtcbin) will not work")
        return
    d = os.path.join(tempfile.gettempdir(), f"deckcord-gst-{os.getuid()}")
    os.makedirs(d, exist_ok=True)
    link = os.path.join(d, "libgstnice.so")
    if os.path.realpath(link) != os.path.realpath(found[0]):
        if os.path.lexists(link):
            os.remove(link)
        os.symlink(found[0], link)
    os.environ["GST_PLUGIN_PATH"] = ":".join(x for x in [d, os.environ.get("GST_PLUGIN_PATH", "")] if x)
    os.environ["GST_REGISTRY"] = os.path.join(d, "registry.bin")
    log.info(f"using nice plugin from {found[0]}")


_ensure_nice_plugin()
require_version("Gst", "1.0")
require_version("GstWebRTC", "1.0")
require_version("GstSdp", "1.0")
from gi.repository import Gst, GstWebRTC, GstSdp # type: ignore

# Both peers are on 127.0.0.1, so no STUN/TURN. Capture gamescope's PipeWire node (the game / Steam UI),
# downscale to 720p30 to keep the software VP8 encoder cheap, and send the default sink's monitor as audio.
PIPELINE_DESC = """
  webrtcbin name=send latency=0
  pipewiresrc target-object=gamescope do-timestamp=true always-copy=true ! videoconvert ! videoscale ! videorate !
  video/x-raw,width=1280,height=720,framerate=30/1 ! queue max-size-buffers=2 leaky=downstream !
  vp8enc deadline=1 cpu-used=8 threads=4 target-bitrate=4000000 keyframe-max-dist=120 ! rtpvp8pay picture-id-mode=15-bit !
  queue ! application/x-rtp,media=video,encoding-name=VP8,payload={video_pt} ! send.
  pulsesrc device="{monitor}" ! audioconvert ! audioresample ! queue ! opusenc ! rtpopuspay !
  queue ! application/x-rtp,media=audio,encoding-name=OPUS,payload={audio_pt} ! send.
"""


def get_payload_types(sdpmsg, video_encoding, audio_encoding):
    video_pt = None
    audio_pt = None

    for i in range(0, sdpmsg.medias_len()):
        media = sdpmsg.get_media(i)

        for j in range(0, media.formats_len()):
            fmt = media.get_format(j)

            if fmt == "webrtc-datachannel":
                continue

            pt = int(fmt)
            caps = media.get_caps_from_media(pt)
            s = caps.get_structure(0)
            encoding_name = s.get_string("encoding-name")

            if video_pt is None and encoding_name == video_encoding:
                video_pt = pt

            elif audio_pt is None and encoding_name == audio_encoding:
                audio_pt = pt

    ret = {video_encoding: video_pt, audio_encoding: audio_pt}
    print(ret)
    return ret


class WebSocket:
    """Minimal RFC 6455 server side: text frames, ping/pong, close."""

    def __init__(self, reader, writer):
        self.reader = reader
        self.writer = writer
        self.closed = False

    @classmethod
    async def accept(cls, reader, writer):
        request = await reader.readuntil(b"\r\n\r\n")
        headers = {}
        for line in request.decode("latin-1").split("\r\n")[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                headers[k.strip().lower()] = v.strip()
        key = headers.get("sec-websocket-key")
        if not key or "websocket" not in headers.get("upgrade", "").lower():
            writer.write(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n")
            await writer.drain()
            writer.close()
            return None
        accept = base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        writer.write(
            ("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
             f"Sec-WebSocket-Accept: {accept}\r\n\r\n").encode()
        )
        await writer.drain()
        return cls(reader, writer)

    async def _send_frame(self, opcode, payload):
        if self.closed:
            return
        n = len(payload)
        if n < 126:
            head = struct.pack("!BB", 0x80 | opcode, n)
        elif n < 65536:
            head = struct.pack("!BBH", 0x80 | opcode, 126, n)
        else:
            head = struct.pack("!BBQ", 0x80 | opcode, 127, n)
        self.writer.write(head + payload)
        await self.writer.drain()

    async def send_json(self, obj):
        await self._send_frame(0x1, json.dumps(obj).encode())

    async def recv(self):
        """Next text message, or None when the connection is closed."""
        buf = b""
        while True:
            try:
                b0, b1 = await self.reader.readexactly(2)
                n = b1 & 0x7F
                if n == 126:
                    (n,) = struct.unpack("!H", await self.reader.readexactly(2))
                elif n == 127:
                    (n,) = struct.unpack("!Q", await self.reader.readexactly(8))
                mask = await self.reader.readexactly(4) if b1 & 0x80 else None
                data = await self.reader.readexactly(n)
            except (asyncio.IncompleteReadError, ConnectionError):
                self.closed = True
                return None
            if mask:
                data = bytes(c ^ mask[i % 4] for i, c in enumerate(data))
            opcode = b0 & 0x0F
            if opcode == 0x8:
                await self.close()
                return None
            if opcode == 0x9:
                await self._send_frame(0xA, data)
                continue
            if opcode in (0x0, 0x1, 0x2):
                buf += data
                if b0 & 0x80:
                    return buf.decode("utf-8", "replace")

    async def close(self):
        if not self.closed:
            try:
                await self._send_frame(0x8, b"")
            except Exception:
                pass
            self.closed = True
        try:
            self.writer.close()
        except Exception:
            pass


class WebRTCServer:
    def __init__(self) -> None:
        Gst.init(None)

        self.loop = asyncio.get_running_loop()
        self.webrtc = None
        self.pipe = None
        self.remote_ws = None

    def start_pipeline(self, create_offer=True, audio_pt=96, video_pt=97):
        audio_monitor = (getoutput("pactl get-default-sink").splitlines() or ["@DEFAULT_SINK@"])[0] + ".monitor"
        log.info(f"Creating pipeline, create_offer: {create_offer}, audio: {audio_monitor}")
        desc = PIPELINE_DESC.format(video_pt=video_pt, audio_pt=audio_pt, monitor=audio_monitor)
        self.pipe = Gst.parse_launch(desc)
        self.webrtc = self.pipe.get_by_name("send")
        self.webrtc.connect("on-negotiation-needed", self.on_negotiation_needed, create_offer)
        self.webrtc.connect("on-ice-candidate", self.send_ice_candidate_message)
        self.pipe.set_state(Gst.State.PLAYING)
        asyncio.ensure_future(self._watch_bus(self.pipe))

    async def _watch_bus(self, pipe):
        # No GLib main loop here, so poll the bus for errors instead of using a signal watch.
        bus = pipe.get_bus()
        while self.pipe is pipe:
            msg = bus.pop_filtered(Gst.MessageType.ERROR)
            if msg:
                log.error(f"pipeline error: {msg.parse_error()}")
            await asyncio.sleep(1)

    def close_pipeline(self):
        if self.pipe:
            self.pipe.set_state(Gst.State.NULL)
            self.pipe = None

        self.webrtc = None

    def _send(self, msg):
        # Called from GStreamer threads.
        ws = self.remote_ws
        if ws:
            asyncio.run_coroutine_threadsafe(ws.send_json(msg), self.loop)

    def on_negotiation_needed(self, _, create_offer):
        if create_offer:
            log.info('Call was connected: creating offer')
            promise = Gst.Promise.new_with_change_func(self.on_offer_created, None, None)
            self.webrtc.emit('create-offer', None, promise)

    def send_ice_candidate_message(self, _, mlineindex, candidate):
        self._send({'ice': {'candidate': candidate, 'sdpMLineIndex': mlineindex}})

    def on_offer_set(self, promise, _, __):
        assert promise.wait() == Gst.PromiseResult.REPLIED
        promise = Gst.Promise.new_with_change_func(self.on_answer_created, None, None)
        self.webrtc.emit("create-answer", None, promise)

    def on_answer_created(self, promise, _, __):
        assert promise.wait() == Gst.PromiseResult.REPLIED
        reply = promise.get_reply()
        answer = reply.get_value("answer")
        promise = Gst.Promise.new()
        self.webrtc.emit("set-local-description", answer, promise)
        promise.interrupt()
        self.send_sdp(answer)

    def send_sdp(self, offer):
        text = offer.sdp.as_text()
        log.info("Sending answer")
        self._send({'sdp': {'type': 'answer', 'sdp': text}})

    async def handle_client(self, reader, writer):
        ws = await WebSocket.accept(reader, writer)
        if ws is None:
            return
        if self.remote_ws and not self.remote_ws.closed:
            await self.remote_ws.close()
        self.close_pipeline()
        self.remote_ws = ws
        log.info("Discord tab connected")
        try:
            while True:
                raw = await ws.recv()
                if raw is None:
                    break
                data = json.loads(raw)

                if "offer" in data:
                    res, sdpmsg = GstSdp.SDPMessage.new_from_text(data["offer"]["sdp"])

                    if not self.webrtc:
                        log.info("Incoming call: received an offer, creating pipeline")
                        pts = get_payload_types(sdpmsg, video_encoding="VP8", audio_encoding="OPUS")
                        assert pts.get("VP8") is not None
                        assert pts.get("OPUS") is not None
                        self.start_pipeline(create_offer=False, video_pt=pts["VP8"], audio_pt=pts["OPUS"])

                    assert self.webrtc
                    offer = GstWebRTC.WebRTCSessionDescription.new(GstWebRTC.WebRTCSDPType.OFFER, sdpmsg)
                    promise = Gst.Promise.new_with_change_func(self.on_offer_set, None, None)
                    self.webrtc.emit("set-remote-description", offer, promise)

                elif "ice" in data:
                    if self.webrtc:
                        candidate = data['ice']['candidate']
                        sdpmlineindex = data['ice']['sdpMLineIndex']
                        self.webrtc.emit('add-ice-candidate', sdpmlineindex, candidate)

                elif "stop" in data:
                    break
        except Exception as e:
            log.error(f"webrtc client error: {e!r}")
        finally:
            await ws.close()
            if self.remote_ws is ws:
                self.remote_ws = None
                self.close_pipeline()
            log.info("Discord tab disconnected, capture stopped")


async def amain():
    server = WebRTCServer()
    srv = await asyncio.start_server(server.handle_client, "127.0.0.1", 65124)
    log.info("Screen capture server listening on 127.0.0.1:65124")
    async with srv:
        await srv.serve_forever()


def main():
    asyncio.run(amain())


if __name__ == "__main__":
    main()
