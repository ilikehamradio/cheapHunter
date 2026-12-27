---
title: The "unencrypted connection" question (http)
summary: If your server only answers over plain http, the app asks before using it: a mild question on your home network, a strong two-step warning anywhere else.
keywords: http, https, unencrypted, not encrypted, warning, home network, reverse proxy
synonyms: use an unencrypted connection, not safe on the internet, http warning, stop using http, is it safe, home network only, turn off home-network mode
section: Forecast
order: 40
image: forecast-http-home.webp
disclaimers: http
---
Cheap Hunter always tries a secure **https://** connection first. Nothing is sent with your key until you agree.

1. **On your home network** (an address like `192.168.x.x` or `10.x.x.x`) you get one mild question. Tap **Use http**
   if that's your server.
2. **Anywhere else** (an internet address or a host name) you get a strong warning in two steps: **Continue**, then
   **Use http anyway**. Better: tap **Cancel** and set up https on the server.

![Use an unencrypted connection? The server's home address didn't answer over https, but it does over plain http](../images/forecast-http-home.webp)

![Unencrypted connection: not safe on the internet, with Cancel and Continue](../images/forecast-http-strong-1.webp)

![Send your key unencrypted? with Cancel and Use http anyway](../images/forecast-http-strong-2.webp)

On the Server screen (the menu, **☰**, at the top right of the forecast, then **Server**), the **Connection** row then says **Home network
only** (or **Not secure** outside your home network), and **Turn off home-network mode** goes back to https or
disconnects. You're asked once per address. Once the server has https, the app switches to it on its own and never goes back to
http. See the server's
[reverse-proxy guide](https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/reverse-proxy.md).
