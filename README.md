# 🎵 Song Quiz Buzzer

Phones become game-show buzzers for a living-room song quiz. The first team to buzz locks everyone else out, their phones flash so they can hold them up, and the host scores the answer.

**Play:** https://gala7516-byte.github.io/song-quiz-buzzer/

## How a game works

1. **TV / laptop:** open the site and tap **Host a game on this screen**, then **Start a new game**. This screen runs the game, so leave it open. Put it on the TV with AirPlay or HDMI.
2. **Host phone:** scan the small **Host** QR code. Your phone becomes the remote with all the buttons and the music cues. Keep that code to yourself.
3. **Players:** scan the big **Players** QR code (or go to the site and type the 4-letter room code), enter a name, pick a team.
4. **Music:** play your playlist in Spotify as usual (the game can store the playlist link for you). The remote tells you when to pause, play, or skip:
   - Someone buzzes → **⏸ PAUSE the music**
   - You tap Reopen → **▶ PLAY the music**
   - You tap Next song → **⏭ SKIP to the next song**

## Rules built in

- First buzz wins the floor. Everyone else is locked out and sees who is answering.
- A countdown (default 5 s) shows on the TV and phones. At zero it shows TIME!; the host decides if the answer counted.
- **Artist ✓** and **Song ✓** are worth 1 point each.
- **Wrong** locks that team out for the rest of the song, then the music resumes and everyone else can buzz again. If they got nothing right, they lose 1 point (can be turned off).
- When **both** artist and song are claimed, the music resumes to fill the gap and buzzers stay closed.
- **Next song** skips ahead, clears lockouts and opens buzzers for everyone.
- **Unlock all teams** reopens the song to everyone if all are stumped. **Reopen** is a manual override.

Host keyboard shortcuts on the TV screen: A artist, S song, W wrong, R reopen, N next.

## Good to know

- Phones talk to the TV browser through free public relay servers (MQTT over secure WebSockets). Everyone can be on Wi-Fi or cellular. Messages are not private, so don't put anything secret in team or player names.
- If the TV page reloads, tap **Resume game** to continue with the same room code and scores. Players reconnect on their own.
- iPhones: keep the screen on and the browser in front. If a phone sleeps, it reconnects when it wakes.
- No accounts, no data stored anywhere except the host's browser.

## Music and Spotify

Two ways to run the music:

- **Manual (default):** play your playlist in Spotify yourself. The host remote tells you when to pause, play or skip.
- **Automatic (optional, Spotify Premium):** the host screen starts your playlist, pauses on every buzz, resumes on Reopen and skips on Next song.

Setting up automatic mode (once):

1. Go to https://developer.spotify.com/dashboard, log in with your Premium account, and tap **Create app**.
2. Any name and description. Redirect URI: `https://gala7516-byte.github.io/song-quiz-buzzer/host.html`. Check **Web API**. Save.
3. Copy the app's **Client ID**.
4. On the host screen, start or resume a game, paste the Client ID under **Spotify: automatic music**, and tap **Connect Spotify**. Approve, then tap **Resume game**.
5. Open Spotify on the device connected to your speaker, pick it under **Play on this Spotify device**, paste your playlist link under Game setup, and use **Test: play playlist** to check.

The login is stored only in the host browser. Note: Spotify's developer policy does not allow its API to be used for games or quizzes, so Spotify may disable your developer app; if that happens the game falls back to manual mode.

## Developing

It's a static site with no build step. To try it in one browser without the network, add `?local=1` to the URLs, for example `host.html?local=1`, and open player tabs with `play.html?room=CODE&local=1&as=Name`.

Libraries included: [MQTT.js](https://github.com/mqttjs/MQTT.js) (MIT) and [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT).
