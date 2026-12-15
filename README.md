# Deckcord

### This fork: Discord in the Steam main menu

Press the **Steam / PS button** and Discord is right there in the main menu: no Decky sidebar,
no leaving your game. Built for controller use on a TV, and works on any device running Steam
Gaming Mode with [Decky Loader](https://decky.xyz): **Steam Deck, ROG Ally, Legion Go, or a PC/mini-PC
running SteamOS or Bazzite.**

<p>
<img src="docs/screenshots/call.png" width="200" alt="In a call">
<img src="docs/screenshots/servers.png" width="200" alt="Change channel">
<img src="docs/screenshots/channels.png" width="200" alt="Voice channels by category">
<img src="docs/screenshots/settings.png" width="200" alt="Voice settings and mic test">
</p>

*(Screenshots use demo data.)*

**What's different from upstream Deckcord:**
- **In-call view**: mute, deafen, leave, who's in the channel, who's talking and what they're playing.
- **Change channel** browser: servers, then voice channels in Discord's own categories and order.
- **Text channels** in their own section, with a simple reader and message box.
- **Voice settings**: push to talk (R5), always-send mic, noise suppression, echo cancellation, and a
  **mic test** with a live level bar that also tells you whether Discord hears you.
- **Watch streams** full screen with stream volume/mute, and **Go Live** to stream your own game (720p30).
- **Friends & DMs**: online friends, open a DM, call them, answer incoming calls (Accept/Decline + toast).
- **Quick replies** in chat ("brb", "gg", ...) and **per-person volume** in calls.
- **Controller battery** toast below 20% and 10%.
- **DualSense mute button** toggles Discord mute (USB or Bluetooth).
- Long names scroll when highlighted, and the menu keeps your call controls in view.
- **Reliability**: survives Steam not being ready at boot, retries the mic until a Bluetooth headset is
  connected, and re-attaches the mic if Discord joins a call without it.

**Install (this fork):**
1. In Decky settings → General, turn on **Developer mode**.
2. Decky settings → **Developer** → *Install Plugin from URL*, paste:
   `https://github.com/saparothRob/Deckcord/releases/latest/download/Deckcord.zip`
3. Open the Steam main menu: **Discord** is under Library. Sign in with the QR code the first time.

Tested on an AMD BC-250 running Bazzite at 1080p. On a Steam Deck (800p) it should work the same.
Please open an issue if anything looks off.
Bluetooth headset mic not picked up? See the headset note in
[bc250-bazzite-setup](https://github.com/saparothRob/bc250-bazzite-setup#whats-in-here).

---

*Original Deckcord README below.*

## Discord on the Deck, made easy

## Features
- Runs web discord as a separate tab in the background.
- Open/Close easily while in-game from the main menu.
- Mute/Deafen/Disconnect and check members in your channel from the QAM.
- One-button post steam screenshots to your recent channels.
- Show your current game as playing status.
- Get notifications for DMs and pings in-game.
- Push-to-talk support, with physical keybind to rear buttons. (R5 Button)
- [Vencord](https://vencord.dev/) gets injected automatically before discord is loaded. It's needed to access a lot of the functionality that allows the plugin to do cool stuff, but also gives ya access to tons of other cool stuff.
- Working screenshare with audio

## How to install  
1. Enable *Developer Mode* in Decky General settings.
2. Go to Developer in Decky settings.
3. Type `http://tzatzikiweeb.moe/Deckcord.zip` in *Install Plugin from URL* and press install

### Deckcord is provided with no gurantee as for its functionality, and I offer no "official" support for it. You can ask in the relevant thread on the [Decky Discord](https://discord.com/invite/U88fbeHyzt) and I will try to help if it's something simple. If it breaks, I will try to fix it, but that's it.

## Credits
- Huge thanks to [@aagaming](https://github.com/AAGaming00) for his enormous contributions towards getting mic working on the SteamClient tab, as well as his general support throughout the development of this plugin.
- Huge thanks to [@Epictek](https://github.com/Epictek) for his help in getting QR Code login working.

- Huge thanks to [@jessebofill](https://github.com/jessebofill) for the menu patching code.
