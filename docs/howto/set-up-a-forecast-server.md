---
title: Get a trail-cam forecast server (what it is)
summary: CheapHunter Forecast is an optional server you run yourself for your trail cameras; see its setup guide, then pair it here.
keywords: forecast server, cheaphunter forecast, trail camera, setup, raspberry pi, server, setup link
synonyms: what is the forecast, how do i get the forecast, trail cam forecast, set up the server, setup link, no forecast server paired
section: Trail-cam forecast
order: 10
image: forecast-unpaired.webp
disclaimers: forecast-limits, privacy, photos-sharing
---
**This part is optional.** CheapHunter Forecast is a server you run yourself (on a home computer or a small box like a
Raspberry Pi). It reads your trail-camera photos and works out the best 2-hour sits for each animal.

1. Set up the server with the
   [CheapHunter Forecast setup guide](https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/setup-guide.md).
2. A brand-new server shows a one-time **setup link** (in its log or from the installer). In Cheap Hunter tap
   **Forecast**, **Pair a server**, and scan or paste the link. Cheap Hunter opens it in your browser (https links
   only).
3. Finish the setup in the browser. At the end it shows a pairing code:
   [pair with it](pair-a-forecast-server.md).

![Trail-cam forecast: No forecast server paired, with the Pair a server button and the link to the setup guide](../images/forecast-unpaired.webp)

<details>
<summary>More detail</summary>

A plain-http setup link isn't opened: anyone on the network could read its one-time code and take over the server.
On your home network, type the link into your browser yourself, or set up https first (see the server's
[reverse-proxy guide](https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/reverse-proxy.md)).
What the forecast means is in the
[forecast user guide](https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/user-guide.md).
Your server and its photos are yours: Cheap Hunter's authors don't run it and see nothing from it.
</details>
