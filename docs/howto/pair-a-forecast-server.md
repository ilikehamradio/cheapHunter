---
title: Connect the app to your forecast server
summary: Tap Forecast, then Scan the code (on your server's page, tap Connect your phone), or Type the address and access key or pairing code.
keywords: pair, connect, add another device, tablet, second phone, qr code, scan, scan the code, admin access key, admin key, access key, token, forecast server, address, type the address
synonyms: connect to my server, scan the qr code, link the app to my server, pairing code, how do i connect the forecast, pair the app
section: Forecast
order: 20
image: forecast-pair.webp
disclaimers: http, privacy, forecast-limits
---
1. Tap **Forecast** on the toolbar. If it's connected to a server already, tap the menu (**☰**) at the top right, then **Server**, and scroll
   to **Connect to another server**.
2. Under **How do you want to connect?**, pick one:
   - **Scan the code**: on your server's web page, tap **Connect your phone**. Then tap **Scan with the camera**, or
     **Use a photo of the code** for a picture or screenshot of it.
   - **Someone sent me a key**: for the message your server copies for your phone ("Can't scan? Copy a message to send
     to your phone"). Paste the whole message, then tap **Connect**.
   - **Type the address**: on your server's page, tap **Connect your phone**, then **Type the address instead**. Type
     the address and the **access key** it shows (the box says **Access key or pairing code**), then tap **Connect**.
   - **A tablet or a second phone:** on a device that's already connected, open the server's **Connect your phone**
     (in the app: **Server → Server settings**; in a browser it's under **Add a tablet or another phone (its own
     key)**) and tap **Add another device**. Then scan that code here, or tap **Type the address** and type the
     pairing code (like `ABCD-EFGH-JKMN`) in the **Access key or pairing code** box. It works once, for 10
     minutes, and this device gets its own key, never the admin key.
3. If the server only answers over plain http, the app asks first: see
   [The "unencrypted connection" question](use-an-http-server.md).

**Other ways to connect** at the top of each step goes back to the three choices.

![Scan the code: Scan with the camera and Use a photo of the code, with Other ways to connect above](../images/forecast-pair.webp)

![Type the address: a server address and a hidden access key or pairing code, with the Connect button](../images/forecast-manual.webp)

The key stays on your phone and isn't included in backups.
