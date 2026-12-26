---
title: Fix a wrong animal
summary: In the Season log (a day, Last 14 days or another range), tap Wrong animal? under a visit's photo, then tap what it really is; the card changes at once and your server learns from it. Picked the wrong one? Tap Wrong animal? again.
keywords: wrong animal, fix, correct, relabel, mislabeled, raccoon, doe, buck, no animal, not an animal, person, undo, change again, learn, season log, last 14 days, recent activity
synonyms: it says raccoon but it's a deer, those deer aren't raccoons, wrong label, change the animal, fix the ai, correct the model, teach it, nothing in the photo
section: Forecast
order: 75
image: forecast-fix-animal.webp
disclaimers: photos-sharing
---
You need your server's admin access key; a share key can't fix animals.

1. Find the visit: on a [Season log](view-the-season-log.md) day card, in its
   [Last 14 days or another range](see-recent-activity.md), or on a photo opened full size.
2. Tap **Wrong animal?** under its photo. A picker opens right there on the screen, not as a pop-up.
3. Tap what it really is: **Not an animal** (a stump, leaves, a shadow, the feeder), **Buck**, **Doe**, **Deer (not
   sure if buck or doe)**, **Fawn**, **Turkey**, **Raccoon**, **Coyote**, another animal, **Something else**,
   **Person** or **Vehicle**. The one it says now is grayed out.
4. More than one at once? Set **How many at once?** first (two does, not one).
5. That's it: the picker closes and the card shows the new animal right away, with a small spinner on that card
   until your server has it. It counts as that in the season log, the visits and the forecast. Picked the wrong one?
   Tap **Wrong animal?** again and pick another, as often as you like. To leave it as it is, tap **✕ Close** instead
   of an animal (on a photo opened full size, the phone's Back button too).
6. If your server can't be reached, the card goes back to what it said and a short note at the bottom says the fix
   wasn't saved. Try again when you have a connection.

![A Season log day with a visit's Wrong animal? picker open: What is it really?, big Not an animal, Buck, Doe, Deer, Fawn, Turkey, Raccoon, Coyote and other buttons, Something else, Person, Vehicle, How many at once? and Close](../images/forecast-fix-animal.webp)

![After a tap: the picker has closed and the card says Doe, Checked by you, with a small spinner while it saves](../images/forecast-fix-animal-saved.webp)

- A **Buck + Doe** card (a buck and a doe that came together) asks **Which one is wrong?**: **Buck**, **Doe** or
  **The whole visit**. Picking Buck changes only the buck in that visit.
- **Your server learns from it.** Photos that look a lot like the one you fixed follow your answer, the server
  checks your photos again in the background, and after every few fixes it trains itself again. Training or new
  models never change a visit you fixed; only a new fix does.
- **Person** and **Vehicle** photos are never shown to a share key, and they count as people at the camera.
- *No **Wrong animal?** button?* You're paired with a share key: only the admin access key can fix animals. Or the
  card has no photo (the web app shows none, and some visits have none): with nothing to judge the animal from,
  there's no button. Use the Android app or your server's web page.
- *"Fixing a wrong animal needs a newer CheapHunter Forecast server"*: update the server
  ([check for new versions](check-for-new-server-versions.md)), then try again.
- Fixes are stored on your own server only. The phone keeps nothing.
