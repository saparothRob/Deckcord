import {
  definePlugin,
  PanelSection,
  PanelSectionRow,
  staticClasses,
  Router,
  sleep,
  Focusable,
} from "@decky/ui";
import { FaDiscord } from "react-icons/fa";

import { patchMenu, closeInlineDiscord } from "./patches/menuPatch";
import { DiscordTab } from "./components/DiscordTab";
import { DiscordPanel } from "./components/DiscordPanel";
import { OpenPanelRoute } from "./components/OpenPanelRoute";
import {
  useDeckcordState,
  isLoaded,
  isLoggedIn,
} from "./hooks/useDeckcordState";

import { MuteButton } from "./components/buttons/MuteButton";
import { DeafenButton } from "./components/buttons/DeafenButton";
import { DisconnectButton } from "./components/buttons/DisconnectButton";
import { PushToTalkButton } from "./components/buttons/PushToTalk";
import {
  VoiceChatChannel,
  VoiceChatMembers,
} from "./components/VoiceChatViews";
import { UploadScreenshot } from "./components/UploadScreenshot";
import { OpenDiscordButton } from "./components/buttons/OpenCloseDiscordButton";
import {
  call,
  routerHook,
  toaster,
  addEventListener,
  removeEventListener,
} from "@decky/api";

declare global {
  interface Window {
    DISCORD_TAB: any;
    DECKCORD: {
      dispatchNotification: any;
      MIC_PEER_CONNECTION: any;
    };
  }
}

const Content = () => {
  const state = useDeckcordState();
  if (!state?.loaded) {
    return (
      <div style={{ display: "flex", justifyContent: "center" }}>
        <h2>Initializing...</h2>
      </div>
    );
  } else if (!state?.logged_in) {
    return (
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          flexDirection: "column",
          paddingLeft: "15px",
        }}
      >
        <h2>Not logged in!</h2>
        <h3>
          Open{" "}
          <b>
            <FaDiscord />
            Discord
          </b>{" "}
          from the Steam Menu and login.
        </h3>
        <h4>If you did not logout, just wait for a few seconds.</h4>
        <OpenDiscordButton />
      </div>
    );
  } else {
    return (
      <div>
        <DiscordPanel />
      </div>
    );
  }
};

export default definePlugin(() => {
  window.DECKCORD = {
    dispatchNotification: (payload: { title: string; body: string }) => {
      console.log("Dispatching Deckcord notification: ", payload);
      toaster.toast(payload);
    },
    MIC_PEER_CONNECTION: undefined,
  };

  let peerConnection: RTCPeerConnection;
  const webrtcEventListener = async (data: any) => {
    if (!data.webrtc) return;
    data = data.webrtc;
    console.log(data);
    if (data.offer) {
      console.log("Deckcord: Starting RTC connection");
      if (peerConnection) peerConnection.close();
      peerConnection = new RTCPeerConnection();
      window.DECKCORD.MIC_PEER_CONNECTION = peerConnection;
      // The mic may not exist yet at boot (e.g. Bluetooth headset still connecting): keep trying.
      let localStream: MediaStream;
      for (;;) {
        try {
          localStream = await navigator.mediaDevices.getUserMedia({
            video: false,
            audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          });
          break;
        } catch (e) {
          console.error("Deckcord: mic not ready, retrying", e);
          await DFL.sleep(2000);
        }
      }
      localStream.getTracks().forEach((track) => {
        peerConnection.addTrack(track, localStream);
      });
      await peerConnection.setRemoteDescription(
        new RTCSessionDescription(data.offer)
      );
      const answer = await peerConnection.createAnswer();
      await peerConnection.setLocalDescription(answer);
      console.log("Deckcord: Sending RTC Answer");
      await call("mic_webrtc_answer", answer);
    } else if (data.ice) {
      try {
        while (peerConnection.remoteDescription == null) await sleep(10);
        await peerConnection.addIceCandidate(data.ice);
      } catch (e) {
        console.error("Deckcord: Error adding received ice candidate", e);
      }
    }
  };
  addEventListener("state", webrtcEventListener);

  let settingsChangeUnregister: any;
  const appLifetimeUnregister =
    SteamClient.GameSessions.RegisterForAppLifetimeNotifications(async () => {
      await sleep(500);
      setPlaying();
    }).unregister;
  const unpatchMenu = patchMenu();
  const closeTimer = setInterval(() => {
    const ms = (Router as any).WindowStore?.GamepadUIMainWindowInstance?.MenuStore;
    if (ms && ms.m_eOpenSideMenu !== 1) closeInlineDiscord();
  }, 700);

  const setPlaying = () => {
    const app = Router.MainRunningApp;
    call("set_rpc", app !== undefined ? app?.display_name : null);
  };

  let lastDisplayIsExternal = false;
  (async () => {
    await isLoaded();

    settingsChangeUnregister = SteamClient.Settings.RegisterForSettingsChanges(
      async (settings: any) => {
        if (settings.bDisplayIsExternal != lastDisplayIsExternal) {
          lastDisplayIsExternal = settings.bDisplayIsExternal;
          const bounds: any = await call("get_screen_bounds");
          window.DISCORD_TAB.HEIGHT = bounds.height;
          window.DISCORD_TAB.WIDTH = bounds.width;
          window.DISCORD_TAB.m_browserView.SetBounds(
            0,
            0,
            bounds.width,
            bounds.height
          );
        }
      }
    );
    await isLoggedIn();
    setPlaying();
  })();

  routerHook.addRoute("/discord", () => {
    return <DiscordTab />;
  });
  routerHook.addRoute("/deckcord", () => {
    return <OpenPanelRoute />;
  });

  return {
    title: <div className={staticClasses.Title}>Discord</div>,
    content: <Content />,
    icon: <FaDiscord />,
    onDismount() {
      unpatchMenu();
      clearInterval(closeTimer);
      routerHook.removeRoute("/deckcord");
      removeEventListener("webrtc", webrtcEventListener);
      try {
        appLifetimeUnregister();
        settingsChangeUnregister();
      } catch (error) { }
    },
    alwaysRender: true,
  };
});
