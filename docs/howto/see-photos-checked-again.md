---
title: See your server check photos again with a better animal model
summary: After your server moves to a better animal model (BioCLIP 2), tap the menu (☰) on the forecast, then Server; Animal model shows how far it is, with Pause and Resume, and Undo once it's done.
keywords: animal model, bioclip 2, checking photos again, re-check, progress, pause, resume, undo, better model, unsure photos
synonyms: my server is checking photos again, new animal model, why did labels change, stop the re-check, pause the check, undo the check
section: Your forecast server
order: 55
image: forecast-recheck.webp
disclaimers: privacy
---
Admin access key only.

When your server gets a better animal model (BioCLIP 2), it reads the photos it was unsure about again, with the
new model, in the background. New photos always come first.

1. On the forecast, tap the menu (**☰**) at the top right, then **Server**.
2. Under **Animal model**, **Now using BioCLIP 2, a better animal model** says it changed. Tap its **✕** when you've read
   it (it closes on the web page too).
3. **Checking photos again: 40% (1,240 of 3,100 animals in 980 photos)** shows how far it is, about how long is left and how many
   labels changed so far.
4. Need the server for something else? Tap **Pause**. It stays paused, even across a restart, until you tap **Resume**,
   and then it carries on where it stopped.
5. Once it's done, **The last check changed N photos** shows there. Tap it to undo the check: the labels it replaced
   come back.

![The Server screen's Animal model: Now using BioCLIP 2, a better animal model with its X, then Checking photos again: 40% with a bar, about 8 min left, 212 labels changed so far, new photos come first, and a Pause button](../images/forecast-recheck.webp)

- Your own fixes ([Fix a wrong animal](fix-a-wrong-animal.md)) are never changed by a check, or by its Undo.
- Only photos under 60% sure are read again (and any that were never sorted). To change that, open
  [Server settings](open-server-settings.md) → **Advanced** → **Detection models** → **Expert: which photos are checked
  again**. It shows how many photos each choice would read before you pick it.
- To see each photo, old against new, open **Server settings** → **Advanced** → **Detection models** → **See what
  changed**.
- It all runs on your own server. Nothing is sent anywhere else, and the phone keeps nothing.
- Share keys never see it. With no signal, or a server older than this feature, nothing shows.
