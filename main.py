from aiohttp.web import (  # type: ignore
    Application,
    get,
    WebSocketResponse,
    AppRunner,
    TCPSite,
)
from asyncio import sleep, create_task, create_subprocess_exec
import aiohttp_cors  # type: ignore
from json import dumps
from pathlib import Path
from subprocess import PIPE

import sys

from decky import logger, DECKY_PLUGIN_DIR, emit  # type: ignore
from logging import INFO

sys.path.append(DECKY_PLUGIN_DIR)

from tab_utils.tab import (
    create_discord_tab,
    setup_discord_tab,
    boot_discord,
    setOSK,
)
from tab_utils.cdp import Tab, get_tab
from discord_client.event_handler import EventHandler

logger.setLevel(INFO)


async def stream_watcher(stream, is_err=False):
    async for line in stream:
        line = line.decode("utf-8")
        if not line.strip():
            continue
        if is_err:
            logger.info("webrtc: " + line.rstrip())  # bc250: surface screen-capture server errors
        else:
            logger.debug(line)


async def initialize():
    tab = await create_discord_tab()
    await setup_discord_tab(tab)
    await boot_discord(tab)

    create_task(watchdog(tab))


async def watchdog(tab: Tab):
    while True:
        while not tab.websocket.closed:
            await sleep(1)

        logger.info("Discord tab websocket is no longer open. Trying to reconnect...")

        try:
            await tab.open_websocket()
            logger.info("Reconnected")

        except:
            break

    logger.info("Discord has died. Re-initializing...")

    while True:
        try:
            await initialize()
            break

        except:
            await sleep(1)


class Plugin:
    server = Application()
    cors = aiohttp_cors.setup(
        server,
        defaults={
            "*": aiohttp_cors.ResourceOptions(
                expose_headers="*", allow_headers="*", allow_credentials=True
            )
        },
    )
    evt_handler = EventHandler()
    last_ws: WebSocketResponse = None

    @classmethod
    async def _mute_button_loop(cls):
        """DualSense / DualSense Edge mic-mute button -> Discord mute (USB and Bluetooth)."""
        import os, glob, asyncio
        loop = asyncio.get_running_loop()
        while True:
            path = None
            for h in glob.glob("/sys/class/hidraw/hidraw*"):
                try:
                    if "DualSense" in open(h + "/device/uevent").read():
                        path = "/dev/" + os.path.basename(h); break
                except Exception:
                    pass
            if not path:
                await asyncio.sleep(3); continue
            try:
                fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
            except Exception as e:
                logger.warning(f"mute button: cannot open {path}: {e!r}")
                await asyncio.sleep(5); continue
            logger.info(f"mute button: watching {path}")
            q = asyncio.Queue()
            def readable():
                try:
                    q.put_nowait(os.read(fd, 128))
                except BlockingIOError:
                    pass
                except OSError:
                    q.put_nowait(None)
            loop.add_reader(fd, readable)
            was = False
            try:
                while True:
                    r = await q.get()
                    if not r:
                        break
                    i = 10 if r[0] == 0x01 else 11 if r[0] == 0x31 else None
                    if i is None or len(r) <= i:
                        continue
                    down = bool(r[i] & 0x04)
                    if down and not was:
                        try:
                            await cls.evt_handler.toggle_mute(act=True)
                            logger.info("mute button: toggled Discord mute")
                        except Exception as e:
                            logger.warning(f"mute button: toggle failed: {e!r}")
                    was = down
            finally:
                loop.remove_reader(fd)
                os.close(fd)
            logger.info("mute button: controller disconnected")
            await asyncio.sleep(2)

    @classmethod
    async def _battery_loop(cls):
        """DualSense battery: toast when a discharging controller drops below 20 % and again below 10 %."""
        import glob, asyncio
        warned = {}  # device -> lowest threshold already announced
        while True:
            try:
                for dev in glob.glob("/sys/class/power_supply/ps-controller-battery-*"):
                    try:
                        cap = int(open(dev + "/capacity").read().strip())
                        status = open(dev + "/status").read().strip()
                    except Exception:
                        continue
                    if status != "Discharging" or cap >= 25:
                        warned.pop(dev, None)  # charging / recharged: arm the warnings again
                        continue
                    for limit in (20, 10):
                        if cap < limit and warned.get(dev, 101) > limit:
                            warned[dev] = limit
                            logger.info(f"battery: {dev} at {cap}%")
                            await cls.evt_handler.notification_queue.put({
                                "title": "Controller battery low" if limit == 20 else "Controller battery critical",
                                "body": f"Controller battery {cap}%",
                            })
                            break
            except Exception as e:
                logger.warning(f"battery loop: {e!r}")
            await asyncio.sleep(60)

    @classmethod
    async def _main(cls):
        logger.info("Starting Deckcord backend")
        while True:  # bc250: Steam may not be ready yet at boot; retry instead of dying
            try:
                await initialize()
                break
            except Exception as e:
                logger.warning(f"initialize failed ({e!r}); retrying in 3 s")
                await __import__("asyncio").sleep(3)
        logger.info("Discord initialized")
        create_task(cls._mute_button_loop())
        create_task(cls._battery_loop())

        cls.server.add_routes(
            [
                get("/openkb", cls._openkb),
                get("/socket", cls._websocket_handler)
            ]
        )
        for r in list(cls.server.router.routes())[:-1]:
            cls.cors.add(r)

        cls.runner = AppRunner(cls.server, access_log=None)
        await cls.runner.setup()
        logger.info("Starting server.")
        await TCPSite(cls.runner, "127.0.0.1", 65123).start()

        cls.shared_js_tab = await get_tab("SharedJSContext")
        await cls.shared_js_tab.open_websocket()
        create_task(cls._notification_dispatcher())

        cls.webrtc_server = await create_subprocess_exec(
            "/usr/bin/python",
            str(Path(DECKY_PLUGIN_DIR) / "gst_webrtc.py"),
            env={
                "LD_LIBRARY_PATH": str(Path(DECKY_PLUGIN_DIR) / "bin"),
                "GI_TYPELIB_PATH": str(Path(DECKY_PLUGIN_DIR) / "bin/girepository-1.0"),
                "GST_PLUGIN_PATH": str(Path(DECKY_PLUGIN_DIR) / "bin/gstreamer-1.0"),
                "GST_VAAPI_ALL_DRIVERS": "1",
                "OPENSSL_CONF": "/etc/ssl/openssl.cnf",
                "DBUS_SESSION_BUS_ADDRESS": "unix:path=/run/user/1000/bus",
                "XDG_RUNTIME_DIR": "/run/user/1000",
                "XDG_DATA_DIRS": "/home/deck/.local/share/flatpak/exports/share:/var/lib/flatpak/exports/share:/usr/local/share:/usr/share",
                "LIBVA_DRIVER_NAME": "radeonsi",
                "PATH": "/usr/bin:/bin",
                "HOME": str(Path.home()),
            },
            stdout=PIPE,
            stderr=PIPE,
        )
        create_task(stream_watcher(cls.webrtc_server.stdout))
        create_task(stream_watcher(cls.webrtc_server.stderr, True))

        async for state in cls.evt_handler.yield_new_state():
            await emit("state", state)

    @classmethod
    async def _openkb(cls, request):
        await cls.shared_js_tab.ensure_open()
        await setOSK(cls.shared_js_tab, True)
        logger.info("Setting discord visibility to true")
        return "OK"

    @classmethod
    async def _websocket_handler(cls, request):
        logger.info("Received websocket connection!")
        ws = WebSocketResponse(max_msg_size=0)
        await ws.prepare(request)
        await cls.evt_handler.main(ws)
        return ws

    @classmethod
    async def _notification_dispatcher(cls):
        async for notification in cls.evt_handler.yield_notification():
            logger.info("Dispatching notification")
            payload = dumps(
                {"title": str(notification.get("title", "")), "body": str(notification.get("body", ""))}
            )
            await cls.shared_js_tab.ensure_open()
            # JSON is a valid JS literal; avoids breaking on quotes in names/messages.
            await cls.shared_js_tab.evaluate(
                f"window.DECKCORD.dispatchNotification({payload});"
            )

    @classmethod
    async def connect_ws(cls):
        await cls.shared_js_tab.ensure_open()
        await cls.shared_js_tab.evaluate(f"window.DECKCORD.connectWs()")

    @classmethod
    async def get_state(cls):
        return cls.evt_handler.build_state_dict()

    @classmethod
    async def toggle_mute(cls):
        logger.info("Toggling mute")
        return await cls.evt_handler.toggle_mute(act=True)

    @classmethod
    async def toggle_deafen(cls):
        logger.info("Toggling deafen")
        return await cls.evt_handler.toggle_deafen(act=True)

    @classmethod
    async def disconnect_vc(cls):
        logger.info("Disconnecting vc")
        return await cls.evt_handler.disconnect_vc()

    @classmethod
    async def set_ptt(cls, value):
        await cls.evt_handler.ws.send_json({"type": "$ptt", "value": value})

    @classmethod
    async def enable_ptt(cls, enabled):
        await cls.evt_handler.ws.send_json({"type": "$setptt", "enabled": enabled})

    @classmethod
    async def set_rpc(cls, game):
        logger.info("Setting RPC")
        await cls.evt_handler.ws.send_json({"type": "$rpc", "game": game})

    @classmethod
    async def get_last_channels(cls):
        return await cls.evt_handler.api.get_last_channels()

    @classmethod
    async def post_screenshot(cls, channel_id, data):
        logger.info("Posting screenshot to " + channel_id)
        r = await cls.evt_handler.api.post_screenshot(channel_id, data)

        if r:
            return True

        payload = dumps({"title": "Deckcord", "body": "Error while posting screenshot"})
        await cls.shared_js_tab.ensure_open()
        await cls.shared_js_tab.evaluate(
            f"DeckyPluginLoader.toaster.toast(JSON.parse('{payload}'));"
        )

    @classmethod
    async def get_screen_bounds(cls):
        return await cls.evt_handler.api.get_screen_bounds()

    @classmethod
    async def lite_guilds(cls):
        return await cls.evt_handler.api.lite("$lite_guilds")

    @classmethod
    async def lite_channels(cls, guild_id):
        return await cls.evt_handler.api.lite("$lite_channels", guild_id)

    @classmethod
    async def lite_voice(cls):
        return await cls.evt_handler.api.lite("$lite_voice")

    @classmethod
    async def lite_watch(cls, user_id):
        return await cls.evt_handler.api.lite("$lite_watch", user_id)

    @classmethod
    async def lite_unwatch(cls):
        return await cls.evt_handler.api.lite("$lite_unwatch")

    @classmethod
    async def lite_join(cls, channel_id):
        return await cls.evt_handler.api.lite("$lite_join", channel_id)

    @classmethod
    async def lite_messages(cls, channel_id):
        return await cls.evt_handler.api.lite("$lite_messages", channel_id)

    @classmethod
    async def lite_send(cls, channel_id, content):
        return await cls.evt_handler.api.lite("$lite_send", channel_id, content=content)

    @classmethod
    async def lite_settings(cls):
        return await cls.evt_handler.api.lite("$lite_settings")

    @classmethod
    async def lite_setting(cls, name, value):
        return await cls.evt_handler.api.lite("$lite_setting", name, value=value)

    @classmethod
    async def lite_golive(cls, start):
        return await cls.evt_handler.api.lite("$lite_golive", value=bool(start))

    @classmethod
    async def lite_volume(cls, user_id, volume, context="default"):
        return await cls.evt_handler.api.lite("$lite_volume", user_id, value=volume, context=context)

    @classmethod
    async def lite_localmute(cls, user_id, context="default"):
        return await cls.evt_handler.api.lite("$lite_localmute", user_id, context=context)

    @classmethod
    async def lite_friends(cls):
        return await cls.evt_handler.api.lite("$lite_friends")

    @classmethod
    async def lite_dm(cls, user_id):
        return await cls.evt_handler.api.lite("$lite_dm", user_id)

    @classmethod
    async def lite_call(cls, channel_id):
        return await cls.evt_handler.api.lite("$lite_call", channel_id)

    @classmethod
    async def lite_answer(cls, channel_id, accept):
        return await cls.evt_handler.api.lite("$lite_answer", channel_id, value=bool(accept))

    @classmethod
    async def go_live(cls):
        await cls.evt_handler.ws.send_json({"type": "$golive", "stop": False})

    @classmethod
    async def stop_go_live(cls):
        await cls.evt_handler.ws.send_json({"type": "$golive", "stop": True})

    @classmethod
    async def mic_webrtc_answer(cls, answer):
        await cls.evt_handler.ws.send_json({"type": "$webrtc", "payload": answer})

    @classmethod
    async def _unload(cls):
        if hasattr(cls, "webrtc_server"):
            cls.webrtc_server.kill()
            await cls.webrtc_server.wait()

        if hasattr(cls, "runner"):
            await cls.runner.shutdown()
            await cls.runner.cleanup()

        if hasattr(cls, "shared_js_tab"):
            await cls.shared_js_tab.ensure_open()
            await cls.shared_js_tab.evaluate(
                """
                window.DISCORD_TAB.m_browserView.SetVisible(false);
                window.DISCORD_TAB.Destroy();
                window.DISCORD_TAB = undefined;
            """
            )
            await cls.shared_js_tab.close_websocket()
