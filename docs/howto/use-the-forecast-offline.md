---
title: See the forecast with no signal or when the server is down
summary: The last forecast you looked at is kept on the phone and shows with a yellow note saying when it was saved.
keywords: offline, saved forecast, no signal, server down, can't reach server, cached
synonyms: forecast not loading, couldn't reach the server, no signal at camp, server is off, old forecast
section: Forecast
order: 80
image: forecast-offline.webp
disclaimers: forecast-limits
---
1. Tap **Forecast** as usual.
2. With no signal, or with the server down, the last forecast for each property and camera you looked at still
   shows, with a yellow note saying when it was saved.
3. The app tries again by itself when the connection is back, or pull down to refresh.
4. The **Server** screen says **Can't reach your server right now** at the top while it's down (with the admin
   access key or a share key). Tap it to try again. If the server answers but has a problem of its own, it says
   **Your server answered with a problem** instead.

![Offline: showing the forecast saved at a given time, it won't update until you have signal or your server is back](../images/forecast-offline.webp)

<details>
<summary>More detail</summary>

- *"Couldn't reach the server".* Check your signal. If the server is only on your home network, it can't be reached
  away from home.
- *"Pair again".* The key was changed or removed on the server. Get a new pairing code and
  [pair again](pair-a-forecast-server.md). A key the server no longer accepts deletes the saved copy. The **Server**
  screen says **Not connected**: **This device was removed from your server** (with a share key: **This key no longer
  works**: ask the owner for a new one), with the ways to connect again right under it.
- *The web app can't connect but the phone app can.* The server must allow the web app (CORS): see the server's setup
  guide.
</details>
