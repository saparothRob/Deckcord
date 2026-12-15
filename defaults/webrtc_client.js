(() => {
    let waitingForMedia = false;
    const getRTCStream = (_) => new Promise((resolve, reject) => {
        if (window.DECKCORD_RTC_STREAM) return resolve(window.DECKCORD_RTC_STREAM);
        
        if (waitingForMedia) return reject();
        waitingForMedia = true;

        const peerConnection = new RTCPeerConnection(null);
        const ws = new WebSocket("ws://127.0.0.1:65124/webrtc");

        window.DECKCORD_PEER_CONNECTION = peerConnection;

        ws.onopen = async (_) => {
            const offer = await peerConnection.createOffer({ offerToReceiveVideo: true, offerToReceiveAudio: true });
            await peerConnection.setLocalDescription(offer);
            ws.send(JSON.stringify({ "offer": offer }));

            peerConnection.addEventListener("icecandidate", event => {
                if (event.candidate) {
                    ws.send(JSON.stringify({ "ice": event.candidate }));
                }
            });
        }
        // Capture server not running / connection dropped before a stream arrived: fail instead of hanging.
        const fail = (why) => {
            if (!waitingForMedia) return;
            waitingForMedia = false;
            try { peerConnection.close(); } catch (e) { }
            reject(new Error(why));
        };
        ws.onerror = () => fail("Deckcord screen capture server is not reachable");
        ws.onclose = () => { window.DECKCORD_RTC_STREAM = undefined; fail("Deckcord screen capture server closed the connection"); };
        ws.onmessage = async (event) => {
            const data = JSON.parse(event.data);
            if (data.sdp) {
                const remoteDescription = new RTCSessionDescription(data.sdp);
                console.log(remoteDescription);
                await peerConnection.setRemoteDescription(remoteDescription);
            }
            else if (data.ice) {
                console.log(data.ice);
                await peerConnection.addIceCandidate(data.ice);
            }
        }

        peerConnection.onconnectionstatechange = (ev) => {
            if (peerConnection.connectionState == "failed") {
                waitingForMedia = false;
                reject("rtc peer connection failed");
            }
        }

        // GStreamer's webrtcbin sends video and audio as separate streams: gather both tracks into one
        // MediaStream (Discord uses the audio track as the stream's sound).
        const combined = new MediaStream();
        let finishTimer = null;
        const finish = () => {
            if (!waitingForMedia) return;
            window.DECKCORD_RTC_STREAM = combined;
            for (const track of combined.getTracks()) {
                track.stop = () => {
                    try { ws.send(JSON.stringify({"stop": ""})); } catch (e) { }
                    peerConnection.close();
                    window.DECKCORD_RTC_STREAM = undefined;
                }
            }
            waitingForMedia = false;
            resolve(combined);
        };
        peerConnection.ontrack = (ev) => {
            combined.addTrack(ev.track);
            const hasVideo = combined.getVideoTracks().length > 0, hasAudio = combined.getAudioTracks().length > 0;
            clearTimeout(finishTimer);
            if (hasVideo && hasAudio) finish();
            else if (hasVideo) finishTimer = setTimeout(finish, 1500);
        };
    });

    window.DECKCORD_GET_DISPLAY_MEDIA = getRTCStream;
    window.navigator.mediaDevices.getDisplayMedia = getRTCStream;
})();