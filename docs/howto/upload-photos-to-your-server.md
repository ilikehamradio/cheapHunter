---
title: Upload trail-camera photos to your forecast server
summary: With the admin access key, tap the menu (☰) at the top right of the forecast, then Upload photos; pick the camera, tap Choose photos (one or many), then Upload; or share photos from your trail-camera app to Cheap Hunter. They go only to your own server.
keywords: upload, photos, share sheet, share to app, sd card, trail camera, jpeg, send photos, server, dcim
synonyms: share from my trail camera app, send photos to my server, get pictures off the sd card, upload trail cam pictures, add photos to the forecast, card reader on phone, share pictures from my trail cam app, send photos from another app
section: Your forecast server
order: 50
image: forecast-upload.webp
disclaimers: server-storage, photos-sharing, regs, http
---
Admin access key only. Photos go to your own forecast server and nowhere else.

1. On the forecast, tap the menu (**☰**) at the top right, then **Upload photos**. It is also under
   **Server → Server tools → Upload photos**. Back returns to where you came from.
2. **Where they go** says where the server saves them.
3. Under **Which camera are they from?**, pick the camera, or **New camera…** and type its name. Your
   **default** camera is picked already: pick another and tap **Make this the default** to change it (your server keeps
   it; an older server has no default). With several cameras and no default, none is picked for you: if you tap **Upload** without one, the screen goes back to the picker, marks it
   and says **Pick the camera these photos are from.**
4. Tap **Choose photos (one or many)** and pick as many as you like. The button shows a small spinner until the
   phone's picker is up. After a large selection, **Reading your selection: … of … photos** shows how far the phone
   is with it. For a whole camera folder, open it (often
   called DCIM, on the phone or its SD card), then tap **⋮** and **Select all**.
5. Tap **Upload**.
6. The first time, the server's warning about writing to your storage shows: read it, check the box and tap
   **Upload** again.
7. Keep the screen open until **Done** says how many were added. If you go Back, the upload goes on while the app is
   open: open **Upload photos** again to see how far it is.

**From your trail-camera app or gallery (Android app):** pick the photos there, tap **Share**, then **Cheap Hunter**.
Upload photos opens with them on the list and your default camera picked. Check the camera and tap **Upload**: nothing is
sent before that. Photos you share later are added to the list, never twice. The phone's Back button returns to the app
you shared from; an upload goes on meanwhile.

![Upload photos: Where they go, Which camera are they from? on the default camera, and Choose photos](../images/forecast-upload.webp)

![Three photos picked, with the Upload 3 photos button](../images/forecast-upload-picked.webp)

![Read this first: the server will write to your storage, with its points and the box to check](../images/forecast-upload-warning.webp)

![Done: how many photos were added and already there](../images/forecast-upload-done.webp)

- Only JPEG photos (.JPG) are sent, as they are, with their date (the server needs it). The app first asks your
  server which ones it has (by file name and size) and sends only the rest. Photos already there are
  skipped, so sending the same ones again is safe.
- If the signal drops, each photo is tried again. Any that didn't get through are listed by name, with the reason. **Try
  those 2 again** (with how many) sends them again; for one photo the button says **Try it again**.
- **A photo without a date isn't saved**: the server has to know when it was taken. **Done** lists these photos by name.
  Edited photos, and ones sent in a message, often lose their date: pick the one from the camera's card. (An older server
  lists them with the ones that didn't upload.)
- If the server has no animal models yet, the photos are saved and wait in line. Download the models in the server's
  settings, under **Detection models**.
- If the app closes during an upload, the screen says so next time: choose the same photos again, and the ones
  already on your server are skipped.

<details>
<summary>More detail</summary>

- **Sharing from another app:**
  - Not connected to your server yet? The app says how many photos are ready. Tap **Connect a server**; they're on the
    list afterwards, as long as you don't close the app.
  - **No date inside:** some trail-camera apps take the date out of a photo when they share it. The screen says how many,
    and **Leave those out** takes them off the list. In that app, save the original photo to your phone, then tap **Choose photos**.
  - **Couldn't be read:** share them again, or save them to your phone first and tap **Choose photos**.
  - **That's a link, not a photo or a place:** the other app shared a web link. Save the photo to your phone in that app, then
    share the photo itself.
  - Photos shared while an upload is running wait, and go on the list when it ends: the running upload isn't touched. Up to 2,000 in one share. **Clear the list** starts over.

- With more than one storage, **Save to** picks where they go: each camera's photos go to the storage that already
  has them unless you pick another.
- No server connected (say, after **Disconnect**)? The screen says **No forecast server paired.** with a **Connect a
  server** button.
- If your photos are in a folder the server can only read (for example a shared link), the screen says so. Tap **Keep
  uploads on this server**: the server makes its own place for uploads, and the photos you have stay where they are
  and are still read. Or tap **Open Server settings** to pick another place, under **Photos**.
- Nothing about the photos is kept on the phone, only a note of an upload in progress (the camera and how many are
  done) until it ends. A share key never sees Upload photos.
</details>
