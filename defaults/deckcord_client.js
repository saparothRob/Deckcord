window.Vencord.Plugins.plugins.Deckcord = {
    name: "Deckcord",
    description: "Plugin required for Deckcord to work",
    authors: [],
    required: true,
    startAt: "DOMContentLoaded",
    async start() {
        // bc250: Discord sometimes joins a call without attaching the mic (it asked before
        // Deckcord's mic bridge was ready). Re-attach it whenever a live call has no mic track.
        setInterval(async () => {
            try {
                const e = Vencord.Webpack.findStore("MediaEngineStore")?.getMediaEngine();
                if (!e) return;
                for (const c of e.connections) {
                    const at = c.audioTransceiver;
                    if (c.pc?.connectionState === "connected" && at && !(at.sender.track?.readyState === "live") && !c.__bc250Fixing) {
                        c.__bc250Fixing = true;
                        try { await c.input.audio.enable(); console.log("Deckcord: re-attached mic"); }
                        finally { setTimeout(() => c.__bc250Fixing = false, 3000); }
                    }
                }
            } catch (err) { console.error("Deckcord mic watcher", err); }
        }, 1500);
        window.old_enumerate_devices = navigator.mediaDevices.enumerateDevices
        navigator.mediaDevices.enumerateDevices = async () => {
            const devices = await window.old_enumerate_devices();
            return devices.filter(f => f.label != "Filter Chain Source" && f.label != "Virtual Source" && !(f.label == "" && f.deviceId == "default"))
        }

        navigator.mediaDevices.getUserMedia = (_) => new Promise(async (resolve, reject) => {
            if (window.MIC_STREAM != undefined && window.MIC_PEER_CONNECTION != undefined && window.MIC_PEER_CONNECTION.connectionState == "connected") {
                console.log("WebRTC stream available. Returning that.");
                return resolve(window.MIC_STREAM);
            }

            console.log("Starting WebRTC handshake for mic stream");
            const peerConnection = new RTCPeerConnection(null);
            window.MIC_PEER_CONNECTION = peerConnection;

            window.DECKCORD_WS.addEventListener("message", async (e) => {
                const data = JSON.parse(e.data);
                if (data.type != "$webrtc") return;

                const remoteDescription = new RTCSessionDescription(data.payload);
                await peerConnection.setRemoteDescription(remoteDescription);
            });

            peerConnection.addEventListener("icecandidate", event => {
                if (event.candidate) {
                    window.DECKCORD_WS.send(JSON.stringify({ type: "$MIC_WEBRTC", ice: event.candidate }));
                }
            });

            peerConnection.onaddstream = (ev) => {
                const stream = ev.stream;
                console.log("WEBRTC STREAM", stream);
                window.MIC_STREAM = stream;
                for (const track of stream.getTracks()) {
                    track.stop = () => { console.log("CALLED STOP ON TRACK") }
                    track
                }
                resolve(stream);
            }

            peerConnection.ontrack = (ev) => {
                ev.track.stop = () => { console.log("CALLED STOP ON TRACK") }
            }

            const offer = await peerConnection.createOffer({ offerToReceiveVideo: false, offerToReceiveAudio: true });
            await peerConnection.setLocalDescription(offer);
            window.DECKCORD_WS.send(JSON.stringify({ type: "$MIC_WEBRTC", offer: offer }));
        });

        function dataURLtoFile(dataurl, filename) {
            var arr = dataurl.split(','),
                mime = arr[0].match(/:(.*?);/)[1],
                bstr = atob(arr[arr.length - 1]),
                n = bstr.length,
                u8arr = new Uint8Array(n);
            while (n--) {
                u8arr[n] = bstr.charCodeAt(n);
            }
            return new File([u8arr], filename, { type: mime });
        }

        function patchTypingField() {
            const t = setInterval(() => {
                try {
                    document.querySelectorAll("[role=\"textbox\"]")[0].onclick = (e) => fetch("http://127.0.0.1:65123/openkb", { mode: "no-cors" });
                    clearInterval(t);
                } catch (err) { }
            }, 100)
        }

        async function getAppId(name) {
            const res = await Vencord.Webpack.Common.RestAPI.get({ url: "/applications/detectable" });
            if (res.ok) {
                const item = res.body.filter(e => e.name == name);
                if (item.length > 0) return item[0].id;
            }
            return "0";
        }

        let CloudUpload;
        CloudUpload = Vencord.Webpack.findLazy(m => m.prototype?.trackUploadFinished);;
        function sendAttachmentToChannel(channelId, attachment_b64, filename) {
            return new Promise((resolve, reject) => {
                const file = dataURLtoFile(`data:text/plain;base64,${attachment_b64}`, filename);
                const upload = new CloudUpload({
                    file: file,
                    isClip: false,
                    isThumbnail: false,
                    platform: 1,
                }, channelId, false, 0);
                upload.on("complete", () => {
                    Vencord.Webpack.Common.RestAPI.post({
                        url: `/channels/${channelId}/messages`,
                        body: {
                            channel_id: channelId,
                            content: "",
                            nonce: Vencord.Webpack.Common.SnowflakeUtils.fromTimestamp(Date.now()),
                            sticker_ids: [],
                            type: 0,
                            attachments: [{
                                id: "0",
                                filename: upload.filename,
                                uploaded_filename: upload.uploadedFilename
                            }]
                        }
                    });
                    resolve(true);
                });
                upload.on("error", () => resolve(false))
                upload.upload();
            })
        }

        let MediaEngineStore, FluxDispatcher;
        console.log("Deckcord: Waiting for FluxDispatcher...");
        Vencord.Webpack.waitFor(["subscribe", "dispatch", "register"], fdm => {
            FluxDispatcher = fdm;
            Vencord.Webpack.waitFor(Vencord.Webpack.filters.byStoreName("MediaEngineStore"), m => {
                MediaEngineStore = m;
                FluxDispatcher.dispatch({ type: "MEDIA_ENGINE_SET_AUDIO_ENABLED", enabled: true, unmute: true });
            });

            function connect() {
                window.DECKCORD_WS = new WebSocket('ws://127.0.0.1:65123/socket');
                window.DECKCORD_WS.addEventListener("message", async function (e) {
                    const data = JSON.parse(e.data);
                    if (data.type.startsWith("$")) {
                        let result;
                        try {
                            switch (data.type) {
                                case "$getuser":
                                    result = Vencord.Webpack.Common.UserStore.getUser(data.id);
                                    break;
                                case "$getchannel":
                                    result = Vencord.Webpack.Common.ChannelStore.getChannel(data.id);
                                    break;
                                case "$getguild":
                                    result = Vencord.Webpack.Common.GuildStore.getGuild(data.id);
                                    break;
                                case "$getmedia":
                                    result = {
                                        mute: MediaEngineStore.isSelfMute(),
                                        deaf: MediaEngineStore.isSelfDeaf(),
                                        live: MediaEngineStore.getGoLiveSource() != undefined
                                    }
                                    break;
                                case "$get_last_channels":
                                    result = {}
                                    const ChannelStore = Vencord.Webpack.Common.ChannelStore;
                                    const GuildStore = Vencord.Webpack.Common.GuildStore;
                                    const channelIds = Object.values(JSON.parse(Vencord.Util.localStorage.SelectedChannelStore).mostRecentSelectedTextChannelIds);
                                    for (const chId of channelIds) {
                                        const ch = ChannelStore.getChannel(chId);
                                        const guild = GuildStore.getGuild(ch.guild_id);
                                        result[chId] = `${ch.name} (${guild.name})`;
                                    }
                                    break;
                                case "$get_screen_bounds":
                                    result = { width: screen.width, height: screen.height }
                                    break;
                                case "$ptt":
                                    try {
                                        MediaEngineStore.getMediaEngine().connections.values().next().value.setForceAudioInput(data.value);
                                    } catch (error) { }
                                    return;
                                case "$setptt":
                                    FluxDispatcher.dispatch({
                                        "type": "AUDIO_SET_MODE",
                                        "context": "default",
                                        "mode": data.enabled ? "PUSH_TO_TALK" : "VOICE_ACTIVITY",
                                        "options": MediaEngineStore.getSettings().modeOptions
                                    });
                                    return;
                                case "$rpc":
                                    FluxDispatcher.dispatch({
                                        type: "LOCAL_ACTIVITY_UPDATE",
                                        activity: data.game ? {
                                            application_id: await getAppId(data.game),
                                            name: data.game,
                                            type: 0,
                                            flags: 1,
                                            timestamps: { start: Date.now() }
                                        } : {},
                                        socketId: "CustomRPC",
                                    });
                                    return;
                                case "$screenshot":
                                    result = await sendAttachmentToChannel(data.channel_id, data.attachment_b64, "screenshot.jpg");
                                    break;
                                case "$golive":
                                    const vc_channel_id = Vencord.Webpack.findStore("SelectedChannelStore").getVoiceChannelId();
                                    if (!vc_channel_id) return;
                                    const vc_guild_id = Vencord.Webpack.Common.ChannelStore.getChannel(vc_channel_id).guild_id;
                                    if (data.stop) Vencord.Webpack.wreq(799808).default(null, null, null);
                                    else Vencord.Webpack.wreq(799808).default(vc_guild_id, vc_channel_id, "Activity Panel");
                                    return;
                                case "$lite_guilds": {
                                    const W = Vencord.Webpack, C = W.Common;
                                    result = W.findStore("SortedGuildStore").getFlattenedGuildIds().map(id => {
                                        const g = C.GuildStore.getGuild(id);
                                        return g ? { id: g.id, name: g.name, icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=96` : null } : null;
                                    }).filter(Boolean);
                                    break;
                                }
                                case "$lite_channels": {
                                    // bc250: follow Discord's own category grouping and sort order
                                    const W = Vencord.Webpack, C = W.Common;
                                    const all = W.findStore("GuildChannelStore").getChannels(data.id);
                                    const VS = W.findStore("VoiceStateStore");
                                    const name = uid => { const u = C.UserStore.getUser(uid); return { id: uid, name: u ? (u.globalName || u.username) : uid, avatar: u && u.avatar ? `https://cdn.discordapp.com/avatars/${uid}/${u.avatar}.png?size=64` : null }; };
                                    const ord = (a, b) => (a.comparator ?? a.channel.position) - (b.comparator ?? b.channel.position);
                                    const key = c => c.parent_id || "null";
                                    const text = (all.SELECTABLE || []).filter(c => c.channel.type === 0 || c.channel.type === 5).sort(ord);
                                    const vocal = (all.VOCAL || []).sort(ord);
                                    const cats = (all[4] || []).slice().sort(ord);
                                    if (!cats.some(c => c.channel.id === "null")) cats.unshift({ channel: { id: "null", name: "" }, comparator: -1 });
                                    const sections = cats.map(c => ({
                                        id: c.channel.id,
                                        name: c.channel.id === "null" ? "" : c.channel.name,
                                        text: text.filter(x => key(x.channel) === c.channel.id).map(x => ({ id: x.channel.id, name: x.channel.name })),
                                        voice: vocal.filter(x => key(x.channel) === c.channel.id).map(x => ({ id: x.channel.id, name: x.channel.name, users: Object.values(VS.getVoiceStatesForChannel(x.channel.id) || {}).map(v => name(v.userId)) }))
                                    })).filter(sec => sec.text.length || sec.voice.length);
                                    result = { sections, text: sections.flatMap(x => x.text), voice: sections.flatMap(x => x.voice) };
                                    break;
                                }
                                case "$lite_settings": {
                                    const ms = Vencord.Webpack.findStore("MediaEngineStore");
                                    const o = ms.getModeOptions();
                                    result = { noise: !!ms.getNoiseCancellation(), echo: !!ms.getEchoCancellation(), autoSens: !!o.autoThreshold, alwaysOn: !o.autoThreshold && o.threshold <= -99 };
                                    break;
                                }
                                case "$lite_setting": {
                                    const W = Vencord.Webpack, F = W.Common.FluxDispatcher, ms = W.findStore("MediaEngineStore");
                                    const v = !!data.value;
                                    if (data.id === "noise") F.dispatch({ type: "AUDIO_SET_NOISE_CANCELLATION", enabled: v, location: "settings" });
                                    else if (data.id === "echo") F.dispatch({ type: "AUDIO_SET_ECHO_CANCELLATION", enabled: v, location: "settings" });
                                    else if (data.id === "alwaysOn") {
                                        const o = ms.getModeOptions();
                                        F.dispatch({ type: "AUDIO_SET_MODE", context: "default", mode: ms.getMode(), options: { ...o, autoThreshold: !v, threshold: v ? -100 : -60 } });
                                    }
                                    result = { ok: true };
                                    break;
                                }
                                case "$lite_voice": {
                                    const W = Vencord.Webpack, C = W.Common;
                                    const sel = W.findStore("SelectedChannelStore").getVoiceChannelId();
                                    if (!sel) { result = { connected: false }; break; }
                                    const ch = C.ChannelStore.getChannel(sel);
                                    const g = ch?.guild_id ? C.GuildStore.getGuild(ch.guild_id) : null;
                                    const SP = W.findStore("SpeakingStore"), PR = W.findStore("PresenceStore"), GM = W.findStore("GuildMemberStore");
                                    const me = C.UserStore.getCurrentUser()?.id;
                                    const states = Object.values(W.findStore("VoiceStateStore").getVoiceStatesForChannel(sel) || {});
                                    result = {
                                        connected: true,
                                        channel: ch?.name || "Call",
                                        guild: g?.name || "Direct call",
                                        guild_icon: g?.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=96` : null,
                                        members: states.map(v => {
                                            const u = C.UserStore.getUser(v.userId);
                                            const act = (PR.getActivities(v.userId) || []).find(a => a.type === 0);
                                            return {
                                                id: v.userId,
                                                me: v.userId === me,
                                                name: (g && GM.getNick(g.id, v.userId)) || u?.globalName || u?.username || "?",
                                                username: u?.username || "",
                                                avatar: u?.avatar ? `https://cdn.discordapp.com/avatars/${v.userId}/${u.avatar}.png?size=96` : null,
                                                muted: !!(v.selfMute || v.mute),
                                                deafened: !!(v.selfDeaf || v.deaf),
                                                speaking: !!SP.isSpeaking(v.userId),
                                                game: act?.name || null
                                            };
                                        })
                                    };
                                    break;
                                }
                                case "$lite_join":
                                    Vencord.Webpack.findByProps("selectVoiceChannel").selectVoiceChannel(data.id || null);
                                    result = { ok: true };
                                    break;
                                case "$lite_messages": {
                                    const W = Vencord.Webpack, C = W.Common;
                                    let msgs = C.MessageStore.getMessages(data.id);
                                    if (!msgs || !msgs.ready || msgs.length === 0) {
                                        await W.findByProps("fetchMessages").fetchMessages({ channelId: data.id, limit: 30 });
                                        msgs = C.MessageStore.getMessages(data.id);
                                    }
                                    result = (msgs?._array || msgs?.toArray?.() || []).slice(-30).map(m => ({
                                        id: m.id,
                                        author: m.author?.globalName || m.author?.username || "?",
                                        content: m.content || (m.attachments?.length ? "[attachment]" : m.embeds?.length ? "[embed]" : ""),
                                        time: new Date(m.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
                                    }));
                                    break;
                                }
                                case "$lite_send":
                                    await Vencord.Webpack.findByProps("sendMessage", "editMessage").sendMessage(data.id, { content: data.content, tts: false, invalidEmojis: [], validNonShortcutEmojis: [] });
                                    result = { ok: true };
                                    break;
                                case "$webrtc":
                                    return
                            }
                        } catch (error) {
                            result = { error: error }
                            if (data.increment == undefined) return;
                        }
                        const payload = {
                            type: "$deckcord_request",
                            increment: data.increment,
                            result: result || {}
                        };
                        console.debug(data, payload);
                        window.DECKCORD_WS.send(JSON.stringify(payload));
                        return;
                    }
                    FluxDispatcher.dispatch(data);
                });

                window.DECKCORD_WS.onopen = function (e) {
                    navigator.mediaDevices.getUserMedia();
                    Vencord.Webpack.waitFor("useState", t =>
                        window.DECKCORD_WS.send(JSON.stringify({
                            type: "LOADED",
                            result: true
                        }))
                    );
                }

                window.DECKCORD_WS.onclose = function (e) {
                    FluxDispatcher._interceptors.pop()
                    setTimeout(function () {
                        connect();
                    }, 100);
                };

                window.DECKCORD_WS.onerror = function (err) {
                    console.error('Socket encountered error: ', err.message, 'Closing socket');
                    window.DECKCORD_WS.close();
                };

                Vencord.Webpack.onceReady.then(t =>
                    window.DECKCORD_WS.send(JSON.stringify({
                        type: "CONNECTION_OPEN",
                        user: Vencord.Webpack.Common.UserStore.getCurrentUser()
                    }))
                );

                FluxDispatcher.addInterceptor(e => {
                    if (e.type == "CHANNEL_SELECT") patchTypingField();
                    const shouldPass = [
                        "CONNECTION_OPEN",
                        "LOGOUT",
                        "CONNECTION_CLOSED",
                        "VOICE_STATE_UPDATES",
                        "VOICE_CHANNEL_SELECT",
                        "AUDIO_TOGGLE_SELF_MUTE",
                        "AUDIO_TOGGLE_SELF_DEAF",
                        "RPC_NOTIFICATION_CREATE",
                        "STREAM_START",
                        "STREAM_STOP"
                    ].includes(e.type);
                    if (shouldPass) {
                        console.log("Dispatching Deckcord event: ", e);
                        window.DECKCORD_WS.send(JSON.stringify(e));
                    }
                });
                console.log("Deckcord: Added event interceptor");
            }
            connect();
        });

        (() => {
            const t = setInterval(() => {
                try {
                    if (window.location.pathname == "/login") {
                        for (const el of document.getElementsByTagName('input')) {
                            el.onclick = (ev) => fetch("http://127.0.0.1:65123/openkb", { mode: "no-cors" });
                        }
                    }
                    clearInterval(t);
                }
                catch (err) { }
            }, 100)
        })();
    }
};