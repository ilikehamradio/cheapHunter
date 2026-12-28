/** What GET /api/v1/share-keys says about the kinds of key (chforecast access.py), as a real server sends it. */
export const SERVER_TIERS = {
  "tiers": [
    {
      "id": "standard",
      "name": "Standard",
      "text": "For a hunting buddy: the forecast, and the season log or its photos if you check them",
      "items": [
        {
          "id": "forecast",
          "name": "Best times to hunt",
          "text": "the forecast",
          "default": true,
          "needs": []
        },
        {
          "id": "activity",
          "name": "Which days animals came",
          "text": "the season log, visits and sightings (no photos)",
          "default": false,
          "needs": []
        },
        {
          "id": "photos",
          "name": "Trail-camera photos",
          "text": "the photos of the visits it can see (off unless you turn it on; the first time, after the photos note)",
          "default": false,
          "needs": [
            "activity"
          ]
        }
      ]
    },
    {
      "id": "privileged",
      "name": "Privileged",
      "text": "For the property's owner: can look at everything you check below, never change anything or open Settings",
      "items": [
        {
          "id": "forecast",
          "name": "Forecast",
          "text": "When animals are moving, and the coming days",
          "default": true,
          "needs": []
        },
        {
          "id": "activity",
          "name": "Season log and activity",
          "text": "Which days animals came, and when",
          "default": true,
          "needs": []
        },
        {
          "id": "photos",
          "name": "Photos in the season log",
          "text": "The pictures of those visits",
          "default": true,
          "needs": [
            "activity"
          ]
        },
        {
          "id": "gallery",
          "name": "Gallery",
          "text": "Every photo by date, with or without animals",
          "default": true,
          "needs": []
        },
        {
          "id": "save",
          "name": "Save and share photos",
          "text": "Copies from the Gallery, without hidden details (GPS, camera data)",
          "default": true,
          "needs": [
            "gallery"
          ]
        },
        {
          "id": "patterns",
          "name": "Patterns",
          "text": "The time of day, weather and moon animals come with",
          "default": true,
          "needs": [
            "activity"
          ]
        },
        {
          "id": "places",
          "name": "Camera places",
          "text": "Where each camera is, and the way it faces",
          "default": true,
          "needs": []
        },
        {
          "id": "people",
          "name": "Photos with people or vehicles",
          "text": "Off: photos where a person or vehicle was spotted are held back. On: they see those photos too",
          "default": false,
          "needs": [
            "photos",
            "gallery"
          ]
        }
      ]
    }
  ],
  "people_notice": "Other people's privacy: they may not know they're in these photos. Turn this on only for someone with a good reason to see them.",
  "relations": [
    "Property owner",
    "Hunting buddy",
    "Family"
  ],
  "privileged_note": {
    "version": 1,
    "title": "Sharing with a property owner",
    "text": "Some states limit sharing trail-camera photos and recent game sightings for hunting, and this key can also let someone keep copies. Who you share with, and following your state's rules, is up to you: check your state's regulations.",
    "accept": "I understand: sharing is my choice and my responsibility.",
    "once": "You accept this once for this server, for Privileged keys.",
    "points": [
      "A Privileged key shows whoever has it everything you check, for the places you pick: it can include the season log, every photo in the Gallery, and full-size copies to save and share.",
      "A copy someone saved stays with them: revoking the key stops new ones, not the ones they have.",
      "Photos where the server spotted a person or a vehicle are held back unless you check Photos with people or vehicles. Those people haven't agreed to being shared, and privacy laws may apply. The detector can miss some.",
      "Laws differ by state, season and land type, and they change. Some states ban using or sending trail-camera photos, or live information about where game is, to help hunt. Check yours each season.",
      "The server removes the photos' hidden details (GPS position, camera make, time stamps saved in the file). Anything printed on the photo itself (date, temperature, camera name, on some cameras the GPS position) stays visible.",
      "Nothing is pushed to anyone: they see what's there when they open it. They're told that their state's laws apply to them too.",
      "CheapHunter Forecast is provided as is, without warranty, under the GPL-3.0-or-later license. Its authors aren't liable for how you share your photos. This is not legal advice."
    ]
  }
};
export const SERVER_SAVE_NOTICE = "Photos are shared with you for personal use only. Some states restrict using or sharing trail-camera photos for hunting: you're responsible for following your state's laws, and for who gets the photos you save. Don't pass this key on.";
export const SERVER_SAVE_LINE = "For personal use. Before you share a photo, check your state's regulations and other people's privacy.";
