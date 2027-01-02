<div align="center">

<img src="docs/room-dusk.webp" width="300" alt="A 3D bedroom at dusk, lit by two bedside lamps, with rain outside the window">

# Aura

**Your day and your home on one screen. Tap a lamp in a live 3D room, and the real one switches.**

A dashboard with your calendars, to-do list, reminders, notes and weather, on top of Home Assistant.<br>It shows your rooms as they are right now: every light, colour, blind and radiator.

[See it in action](#see-it-in-action) &nbsp;·&nbsp; [Set it up](#set-it-up) &nbsp;·&nbsp; [Make it yours](#make-it-yours) &nbsp;·&nbsp; [Get help](#something-isnt-working) &nbsp;·&nbsp; [How it works](#how-it-works)

</div>

<br>

## See it in action

<div align="center">

<a href="docs/demo.mp4"><img src="docs/demo.webp" width="100%" alt="On the Today page a task is ticked off and another is added. A day in the calendar is opened, then a work calendar from Outlook joins a personal and a family one. In the living room, taps switch the ceiling light and the floor lamp, the lamp turns violet, the TV comes on, and the room is dragged around to see it from other sides."></a>

<sub>Your day, a new calendar and a room full of lamps, in 44 seconds. Shown with sample data.</sub>

<a href="docs/demo.mp4"><b>Open the full-quality video</b></a>

</div>

<br>

## Your day, at a glance

<div align="center">

<img src="docs/screen-home.webp" width="100%" alt="The Today page, near-black with mint accents: a large clock with the next event, a month calendar with three colour-coded calendars and the agenda for today, a live 3D living room, the weather with a five-day forecast, a to-do list, reminders and notes">

</div>

<br>

- **Calendars.** Google, Apple and Outlook side by side, each in its own colour.
- **What's next.** The clock counts down to your next event or reminder.
- **To-do, reminders and notes.** Add something on your phone and it shows up on the tablet on the wall.
- **Weather and home.** Today, the next five days, and a room of your choice, live.

<br>

## On your phone, too

<div align="center">

<img src="docs/screen-phone.webp" width="720" alt="Aura on three phone screens: the clock and weather, the to-do list with reminders and notes, and the living room with its lamps">

</div>

<br>

## From morning to night

The daylight in your rooms follows the sun.

<table>
  <tr>
    <td width="33%"><img src="docs/room-day.webp" alt="Living room by day"></td>
    <td width="33%"><img src="docs/room-dusk.webp" alt="Bedroom at dusk"></td>
    <td width="33%"><img src="docs/room-night.webp" alt="Home office at night"></td>
  </tr>
  <tr>
    <td align="center"><b>Day</b></td>
    <td align="center"><b>Dusk</b></td>
    <td align="center"><b>Night</b></td>
  </tr>
</table>

<br>

## Your rooms, as they are right now

<div align="center">

<img src="docs/screen-room.webp" width="100%" alt="The living room at dusk in live 3D, with a violet floor lamp, next to switches and sliders for its lamps, TV and heating">

</div>

<br>

<table>
  <tr>
    <td width="25%"><img src="docs/live-off.webp" alt="The living room with its lamps off and the radiator glowing"></td>
    <td width="25%"><img src="docs/live-on.webp" alt="The same room with both lamps on"></td>
    <td width="25%"><img src="docs/live-colour.webp" alt="The same room with one lamp glowing violet"></td>
    <td width="25%"><img src="docs/live-tv.webp" alt="The same room with the TV on and the blind closed"></td>
  </tr>
  <tr>
    <td align="center"><b>Heating on</b></td>
    <td align="center"><b>Lamps on</b></td>
    <td align="center"><b>Any colour</b></td>
    <td align="center"><b>TV on, blind down</b></td>
  </tr>
</table>

Lamps show their real brightness and colour. Radiators glow while they heat, doors swing open, and the windows show rain, snow, fog or sun.

Drag to turn the room. Pinch, scroll or double-click to zoom in on something. While zoomed in, move around with two fingers, or hold <kbd>Shift</kbd> and drag with a mouse. The home button brings back the view you started with. So does leaving the room.

<br>

## Set it up

You don't need to know how to code. You paste one line, and Aura sets itself up together with [Room Designer](https://github.com/siddhesh1008/room-designer), where you draw your rooms. Most of the time is waiting.

**You need** a Mac, a Windows PC or a Linux computer. Aura works while that computer is on, so one that always runs is best. For lights and other devices you also need [Home Assistant](https://www.home-assistant.io). Everything else works without it.

### Step 1. Install Docker Desktop

Docker is a free app for personal use that keeps Aura running in the background.

1. Download [Docker Desktop](https://www.docker.com/products/docker-desktop/) and install it like any other app.
2. Open it and accept its terms. You can skip signing in.
3. Wait until it says it's running. On Windows, it may ask you to restart first.

### Step 2. Paste one line

<table>
  <tr><th align="left">On a Mac</th><th align="left">On Windows</th></tr>
  <tr>
    <td valign="top">Press <kbd>⌘</kbd> <kbd>Space</kbd>, type <b>Terminal</b> and press <kbd>Return</kbd>.</td>
    <td valign="top">Press the <kbd>Windows</kbd> key, type <b>PowerShell</b> and press <kbd>Enter</kbd>.</td>
  </tr>
</table>

A window with text opens. Copy the line for your computer, paste it there and press <kbd>Return</kbd> or <kbd>Enter</kbd>.

**Mac or Linux**

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/siddhesh1008/aura/main/install.sh)"
```

**Windows**

```powershell
irm https://raw.githubusercontent.com/siddhesh1008/aura/main/install.ps1 | iex
```

It asks if you want a password. Type one, or press Enter to go without.

> [!IMPORTANT]
> Anyone on your network who can open Aura can control the devices in your rooms. Set a password if you share your Wi-Fi, and don't put Aura on the open internet.

### Step 3. Open Aura

When you see **Ready**, Aura opens in your browser. The window also shows an address for your phone or tablet, such as `http://192.168.1.8:8099`. It works on the same Wi-Fi.

> [!TIP]
> Open that address on your phone, then choose **Share** and **Add to Home Screen**. Aura gets its own icon, like an app.

### Later on

| To do this | Do this |
| :-- | :-- |
| Update Aura, or change the password | Paste the same line again. Your rooms, calendars and lists are kept |
| Stop or start it | In Docker Desktop, open **Containers** and use the buttons next to **aura** |
| Have it start with your computer | In Docker Desktop's settings, turn on **Start Docker Desktop when you sign in** |
| Remove it | In Docker Desktop, delete **aura** under **Containers** and **aura_aura-data** under **Volumes**. Then delete the **Aura** folder in your home folder. This erases your rooms, lists and calendar links |

<details>
<summary><b>On a Linux server, or without the installer</b></summary>
<br>

On Linux, install [Docker Engine](https://docs.docker.com/engine/install/) first, then use the line for Mac or Linux above.

To do it all by hand, download or clone this repository, open a terminal in its folder and run:

```bash
docker compose up -d --build
```

Then open **http://localhost:8099**. To change the port or set a password, copy `.env.example` to `.env`, edit it, and run the command again. If you'd rather answer questions, run `bash setup.sh`. To stop Aura, run `bash stop.sh`, and to update it, `bash update.sh`.

</details>

<br>

## Make it yours

Do these in any order. Your to-do list, reminders and notes work right away.

### Add your calendars

On the Today page, choose **Add a calendar**. Pick yours, and Aura shows where to find its private link.

<div align="center">

<img src="docs/screen-calendars.webp" width="100%" alt="The Calendars window with a personal, a family and a work calendar, and three short steps for adding another one from Google">

</div>

<br>

| Calendar | The link to copy |
| :-- | :-- |
| Google | On a computer: **Settings**, your calendar, **Integrate calendar**, then **Secret address in iCal format** |
| Apple | In Calendar on your iPhone, turn on **Public Calendar** for an iCloud calendar, then **Share Link** |
| Outlook | On the web: **Settings**, **Calendar**, **Shared calendars**, **Publish a calendar**, then the **ICS** link |
| Others | An **iCal**, **ICS** or **webcal** link |

You can add up to 20. Aura can only read them, never change them. Keep the links to yourself: anyone who has one can read that calendar.

> [!NOTE]
> Work accounts sometimes have these links turned off. Only your company's IT team can allow them.

### Connect Home Assistant

1. In Aura, choose the gear at the top right.
2. Enter your Home Assistant address, such as `http://192.168.1.20:8123`. You can find the numbers in Home Assistant under **Settings**, **System**, **Network**.
3. Sign in on Home Assistant's own page. Aura never sees your password.

### Draw your rooms

1. On the Today page, choose **Add a room**. Room Designer opens. If you already have rooms, choose the gear and then **Design a room**.
2. Drag in your furniture and lamps, or start from a ready-made room.
3. Choose **Add to Aura**. Aura opens and asks before adding the room.
4. In the room's settings, choose **Match by name** to connect your real lamps. Check each one, and you're done.

### Add your Nanoleaf panels

Aura shows the exact pattern you have on your wall. Nothing to draw: the panels tell Aura where each piece is. It's made for Shapes, Lines, Canvas, Elements and Light Panels, and works without Home Assistant.

1. Find the IP address of your panels. Your router lists it with its connected devices.
2. In Aura, choose the gear, then **Add Nanoleaf panels**, and enter the address.
3. Hold the power button on the panels for 5 to 7 seconds, until the lights blink. Then press **Pair** within 30 seconds.

Under **Lights** you can now switch the panels, dim them and choose a scene. If the pattern looks tilted, turn it with the arrows.

> [!NOTE]
> Hold the button only until the lights blink. Resetting the panels is something else, and can disconnect your other apps.

<details>
<summary><b>Show Aura inside Home Assistant</b></summary>
<br>

In Home Assistant, go to **Settings**, then **Dashboards**, and add a **Webpage** dashboard with Aura's address. If you open Home Assistant over HTTPS, Aura needs an HTTPS address too.

</details>

<br>

## Something isn't working?

| What you see | What to try |
| :-- | :-- |
| Docker isn't installed or isn't running | Open Docker Desktop, wait until it says it's running, and paste the line again |
| Setup stopped halfway | Paste the line again. If it stops at the same place, the end of `setup.log` in the **Aura** folder says why |
| Your phone can't open Aura | Check that it's on the same Wi-Fi. If your computer's firewall asks, allow Docker |
| Aura can't find Home Assistant | Use the address with numbers. Names ending in `.local` often don't work inside Docker |
| **Room Designer isn't running** | Paste the line again. If another program uses number 5183, close it first |
| A calendar link isn't accepted | Copy the whole link again. For Google, it must be the **secret** address |
| Nanoleaf panels can't be reached | Check their address in your router, as it may have changed. Add them again with the new one, and they keep their name |
| A device says **Not found** | Its name changed in Home Assistant. Choose it again in Setup |

Still stuck? [Open an issue](https://github.com/siddhesh1008/aura/issues) and say what you see. Leave out passwords and calendar links.

<br>

## How it works

Aura runs beside Home Assistant and keeps one connection open to it. When something changes at home, every open screen follows. When you tap a lamp, Aura asks Home Assistant to switch it.

- **Your sign-in stays on the server.** It is never sent to your phone or tablet, and Aura never sees your Home Assistant password.
- **Your calendar links stay on the server too.** Anyone who has such a link can read the calendar, so Aura never shows it again.
- **So does the key to your Nanoleaf panels.** Aura gets its own key, separate from your other apps, and gives it back when you remove the panels.
- **Only what you place in a room can be controlled.** Locks, garage doors, gates and doors only show their state.
- **It copes when Home Assistant is offline.** You see how things were, the controls pause, and Aura reconnects by itself.

<br>

## Good to know

- Weather, calendars, to-do, reminders and notes work without Home Assistant. Anyone who can open your Aura can read them.
- Aura checks your calendars every 15 minutes. Google, Apple and Outlook can take longer to pass on a change.
- Reminders show up on every open Aura screen. They aren't sent to your phone yet.
- The weather comes from [Open-Meteo](https://open-meteo.com), which is free for personal use and needs no account. Choose your town on the Today page. Aura sends Open-Meteo only what you search for and the town's position, and asks for new weather every 15 minutes.
- Nanoleaf panels don't report their colours while a scene is moving. Aura shows the scene's own colours instead, so the movement won't match exactly.
- To change the furniture in a room, edit it in Room Designer and choose **Add to Aura** again, then **Update room**. Devices stay connected where Aura can tell which is which.
- You can also add rooms from files. In Room Designer, open **Presets** and choose **Download**.
- The password isn't encrypted if you open Aura over plain HTTP.
- To move to another computer, connect it there and add your rooms again.

<details>
<summary><b>For developers</b></summary>
<br>

Built with React, Three.js and TypeScript. The server needs only Node.js and [ical.js](https://github.com/kewisch/ical.js), which reads the calendars.

| File | What it does |
| :-- | :-- |
| `install.sh`, `install.ps1` | Download Aura and set it up, on Mac and Linux or on Windows |
| `setup.sh` | Settings, building and starting |
| `compose.yaml` | Runs Aura and Room Designer together |
| `src/scene/view.ts` | Live 3D view of a room |
| `src/HomePage.tsx` | Today page with the clock, weather and your home |
| `src/Lists.tsx` | To-do, reminders and notes |
| `src/CalendarPanel.tsx` | Month, agenda and the window for adding calendars |
| `server/calendars.ts` | Reading calendar links and keeping them up to date |
| `server/ics.ts` | Time zones and repeating events |
| `src/day.ts` | How those are stored, checked and changed |
| `src/designer.ts` | Finds Room Designer and links to it |
| `src/outside.ts`, `server/outside.ts` | Weather from Open-Meteo |
| `src/LightsPage.tsx`, `src/panels.ts` | Nanoleaf page, and how each kind of panel is drawn |
| `server/nanoleaf/` | Pairing with Nanoleaf panels and following them |
| `src/entities.ts` | What Home Assistant's states mean for a room |
| `src/home.ts` | Reading and checking room files |
| `server/ha.ts` | Connection to Home Assistant |
| `server/api.ts` | Sign-in, live updates and saving |

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev       # http://localhost:5184
npm test
npm run build     # app and server in dist/
```

`model.ts`, `weather.ts`, `match.ts`, `furniture.ts` and `sky.ts` come from Room Designer. When you add furniture there, copy them across. Both apps also share `src/outside.ts`, so keep the two copies the same.

To connect without signing in through the browser, set `HA_URL` and `HA_TOKEN` in `.env`.

</details>

<br>

## License

[MIT](LICENSE) © 2026 Siddhesh Salunkhe

<sub>Aura is an independent project. It isn't connected to or endorsed by Home Assistant.</sub>
