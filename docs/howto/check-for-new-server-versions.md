---
title: Find out when your forecast server has a new version
summary: With the admin access key, turn on Check for new versions in the forecast's Server section; "Version X is out" shows there when there's one.
keywords: check for new versions, update check, server update, new version, notice, admin
synonyms: update my forecast server, is there a new version, server update notification, version is out
section: Your forecast server
order: 15
image: forecast-update-check.webp
disclaimers: privacy
---
Admin access key only.

1. Tap **Forecast** and scroll to **Server**.
2. Turn on **Check for new versions**. It's your server's own setting (the same switch as in its web page's
   Settings → Status), and it's off until you turn it on.
3. When there's a newer version, **"Version X.Y.Z is out (you have ...)"** shows at the top of the Server section.
   Tap it: your server's own update steps open in your browser. Not now? Tap its **✕**: it stays hidden until
   the next version is out.

![The Server section: Version 0.1.30 is out (you have 0.1.29) with its X to hide it, tap for the steps to update your server, and the Check for new versions switch turned on](../images/forecast-update-check.webp)

- Your server does the checking, once a day, asking GitHub for the newest version number. Cheap Hunter itself
  never contacts GitHub for this, and nothing about you is sent.
- It never updates the server by itself: you pick when.
- No switch? The server is older than this setting: update it once by hand (its setup guide has the steps).
- Share keys never see it, and with no signal neither the switch nor the notice shows.
- The ✕ only hides the notice on this phone. To stop the checks, turn the switch off.
