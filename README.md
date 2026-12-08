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
- **Wrong** locks that team out for the rest of the song. If they got nothing right, they lose 1 point (can be turned off).
- **Reopen** lets the remaining teams buzz again. **Unlock all teams** reopens the song to everyone if all are stumped.
- **Next song** clears lockouts and opens buzzers.

Host keyboard shortcuts on the TV screen: A artist, S song, W wrong, R reopen, N next.

## Good to know

- Phones connect straight to the TV browser (WebRTC through the free PeerJS service). Everyone can be on Wi-Fi or cellular.
- If the TV page reloads, tap **Resume game** to continue with the same room code and scores. Players reconnect on their own.
- iPhones: keep the screen on and the browser in front. If a phone sleeps, it reconnects when it wakes.
- No accounts, no data stored anywhere except the host's browser.

## Music and Spotify

The game does not connect to Spotify. Spotify's developer policy does not allow its API to be used for games or trivia quizzes, so the host controls the music by hand, guided by the on-screen cues.

## Developing

It's a static site with no build step. To try it in one browser without the network, add `?local=1` to the URLs, for example `host.html?local=1`, and open player tabs with `play.html?room=CODE&local=1&as=Name`.

Libraries included: [PeerJS](https://peerjs.com) (MIT) and [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT).
