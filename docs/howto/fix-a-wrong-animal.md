---
title: Fix a wrong animal
summary: In the Season log (a day, Last 14 days or another range), tap Wrong animal? under a visit's photo, then tap what it really is; the card changes at once and your server learns from it. Picked the wrong one? Tap Wrong animal? again.
keywords: wrong animal, gallery, fix, correct, relabel, mislabeled, raccoon, doe, buck, no animal, not an animal, person, undo, change again, learn, season log, last 14 days, recent activity
synonyms: it says raccoon but it's a deer, those deer aren't raccoons, wrong label, change the animal, fix the ai, correct the model, teach it, nothing in the photo
section: Forecast
order: 75
image: forecast-fix-animal.webp
disclaimers: photos-sharing
---
You need your server's admin access key; a share key can't fix animals.

1. Find the visit: on a [Season log](view-the-season-log.md) day card, in its
   [Last 14 days or another range](see-recent-activity.md), on a photo opened full size, or on one open in the
   [Gallery](look-through-your-photos-in-the-gallery.md).
2. Tap **Wrong animal?** at the bottom of its card. A picker opens right there on the screen, not as a pop-up.
3. Read the line on top: it says whether the fix changes **this photo only** or **the whole visit** (and how many
   photos), and which other animals in it stay as they are. For just the photo on the card, tap **Only this photo**.
   On a photo opened full size, it's always that one photo. In the Gallery it's that photo too, unless you tap **The whole visit**.
4. Tap what it really is. **Not an animal** (a stump, a salt block, a branch) is the wide button on top, then the usual
   animals: **Buck**, **Doe**, **Deer (not sure if buck or doe)**, **Fawn**, **Turkey**, **Raccoon**, **Coyote** and a
   few more. **More animals** opens the rest right there, with **Something else**, **Person** and **Vehicle**. The one
   it is now is grayed out. Wrong number? Set **How many at once?** first. If only the number is wrong, change it, then
   tap the same animal.
5. That's it: the picker closes and the card shows the new animal right away, with a small spinner on that card
   until your server has it. It counts as that in the season log, the visits and the forecast. Picked the wrong one?
   Tap **Wrong animal?** again and pick another, as often as you like. To leave it as it is, tap **✕ Close** instead
   of an animal (on a photo opened full size, the phone's Back button too).
6. If it can't be saved (no connection, or the server is busy), the card goes back to what it said and tells you why,
   with **Try again**.

![A Season log day with a visit's Wrong animal? picker open: What is it really?, what the fix changes, a wide Not an animal button, then Buck, Doe, Deer, Fawn, Turkey and other buttons, More animals, How many at once? and Close](../images/forecast-fix-animal.webp)

![After a tap: the picker has closed and the card says Doe, Checked by you, with a small spinner while it saves](../images/forecast-fix-animal-saved.webp)

- **After Not an animal**, your server may show more photos of the same stump or salt block and ask whether to clear them
  too. The ones it's sure about are picked already: tap a photo to pick it or leave it out, tap **Whole photo** to see
  more, then **Clear**. **Undo** shows for a few seconds. **✕ No** leaves them as they are. Older servers don't ask.

  ![After Not an animal: 10 more photos may show the same thing, cards of a stump with check marks, their dates and Whole photo buttons](../images/forecast-same-thing.webp)

- **One buck among the does?** A visit of does can hold a photo of a buck the server took for a doe. Tap the card,
  swipe to the buck's photo, tap **Wrong animal?** and then **Buck**. The card becomes **Buck + Doe**, and the does stay
  does. (With an older server, a card opens only its best photo. Updating the server adds the rest.)
- A **Buck + Doe** card (a buck and a doe that came together) asks **Which one is wrong?**: **Buck**, **Doe** or
  **All of them**. Picking Buck changes only the buck in that visit.
- **Your server learns from it.** New photos that look a lot like the one you fixed follow your answer. The fix
  itself changes only what you fixed, not the photo beside it. After every few fixes the server trains itself again and
  checks your other photos with what it learned. Training or new models never change a visit you fixed; only a new fix
  does. (An older server may also change stored photos that look the same.)
- *An older server?* It may show every animal in one list, without the line about what the fix changes. Updating the
  server adds both.
- **Person** and **Vehicle** photos are kept from share keys (a [Privileged key](share-with-the-property-owner.md) gets
  them only if you turned them on for it), and they count as people at the camera.
- *No **Wrong animal?** button?* You're paired with a share key: only the admin access key can fix animals. Or the
  card has no photo (the web app shows none, and some visits have none): with nothing to judge the animal from,
  there's no button. Use the Android app or your server's web page.
- *"Fixing a wrong animal needs a newer CheapHunter Forecast server"*: update the server
  ([check for new versions](check-for-new-server-versions.md)), then try again.
- Fixes are stored on your own server only. The phone keeps nothing.
