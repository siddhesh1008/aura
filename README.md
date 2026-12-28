<div align="center">

<img src="docs/room-dusk.webp" width="300" alt="A 3D bedroom at dusk, lit by two bedside lamps, with rain outside the window">

# Aura

**Your day and your home on one screen. Tap a lamp in a live 3D room, and the real one switches.**

A dashboard with your calendars, to-do list, reminders, notes and weather, on top of Home Assistant.<br>It shows your rooms as they are right now: every light, colour, blind and radiator.

[See it in action](#see-it-in-action) &nbsp;·&nbsp; [Get started](#get-started) &nbsp;·&nbsp; [Connect your home](#connect-your-home) &nbsp;·&nbsp; [How it works](#how-it-works)

</div>

<br>

## See it in action

<div align="center">

<img src="docs/demo.webp" width="100%" alt="From an overview of three rooms at night, the living room opens. Taps switch on the ceiling light, switch off the floor lamp and turn on the TV. A lamp turns violet, then warm white again. The room is dragged around to see it from another side. Back on the overview, one button turns every light off and on.">

<sub>Tapping lamps, changing colours and turning the room around, in 22 seconds.</sub>

</div>

<br>

## Your day, at a glance

<div align="center">

<img src="docs/screen-home.webp" width="100%" alt="The Today page, near-black with mint accents: a large clock with the next event, a month calendar with three colour-coded calendars and the agenda for today, a live 3D living room, the weather with a five-day forecast, a to-do list, reminders and notes">

</div>

<br>

Your calendars, the weather, your to-do list, reminders and notes, next to your home as it is right now. Add something on your phone and it shows up on the tablet on the wall.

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

<br>

## Get started

You don't need to know how to code. One script checks your computer, asks about a password, and opens Aura when it's ready.

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and open it once. On a Linux server, install [Docker Engine](https://docs.docker.com/engine/install/) instead.
2. Download Aura: choose **Code**, then **Download ZIP** at the top of this page, and unzip it.
3. Open a terminal in the Aura folder and run:

```bash
bash setup.sh
```

When it finishes, it shows the address to open on this computer, and one for your phone or tablet.

> [!TIP]
> On a Mac you can double-click **Set up Aura.command** instead. If macOS blocks it, use the terminal command above.

| To do this | Run this |
| :-- | :-- |
| Start Aura, or change the password | `bash setup.sh` |
| Stop it | `bash stop.sh` |
| Update it | `bash update.sh` |

Your rooms and settings are kept every time.

<details>
<summary><b>On Windows, or without the script</b></summary>
<br>

Open a terminal in the Aura folder and run:

```bash
docker compose up -d --build
```

Then open **http://localhost:8099**. To change the port or set a password, copy `.env.example` to `.env`, edit it, and run the command again.

</details>

<br>

## Connect your home

1. Open Aura and enter your Home Assistant address, such as `http://192.168.1.20:8123`. Then sign in on Home Assistant's own page.
2. Start [Room Designer](https://github.com/siddhesh1008/room-designer), then choose **Add a room** in Aura. Design your room and choose **Add to Aura**. Aura opens and asks before adding the room.
3. In the room's settings, choose **Match by name**. Check each device, and you're done.

> [!IMPORTANT]
> Anyone on your network who can open Aura can control the devices in your rooms. Set a password if you share your Wi-Fi, and don't put Aura on the open internet.

<details>
<summary><b>Show Aura inside Home Assistant</b></summary>
<br>

In Home Assistant, go to **Settings**, then **Dashboards**, and add a **Webpage** dashboard with Aura's address. If you open Home Assistant over HTTPS, Aura needs an HTTPS address too.

</details>

<br>

## Add your calendars

On the Today page, choose **Add a calendar**. Aura shows where to find the link for each one:

| Calendar | The link to copy |
| :-- | :-- |
| Google | **Settings**, your calendar, **Integrate calendar**, then **Secret address in iCal format** |
| Apple | In Calendar on your iPhone, turn on **Public Calendar** for an iCloud calendar, then **Share Link** |
| Outlook | On the web: **Settings**, **Calendar**, **Shared calendars**, **Publish a calendar**, then the **ICS** link |
| Others | An **iCal**, **ICS** or **webcal** link |

Add as many as you like, up to 20. Each gets its own colour. Aura can only read them, never change them.

> [!NOTE]
> Work accounts sometimes have these links turned off. Only your company's IT team can allow them.

<br>

## How it works

Aura runs beside Home Assistant and keeps one connection open to it. When something changes at home, every open screen follows. When you tap a lamp, Aura asks Home Assistant to switch it.

- **Your sign-in stays on the server.** It is never sent to your phone or tablet, and Aura never sees your Home Assistant password.
- **Your calendar links stay on the server too.** Anyone who has such a link can read the calendar, so Aura never shows it again.
- **Only what you place in a room can be controlled.** Locks, garage doors, gates and doors only show their state.
- **It copes when Home Assistant is offline.** You see how things were, the controls pause, and Aura reconnects by itself.

<br>

## Good to know

- Calendars, to-do, reminders and notes work without Home Assistant. Anyone who can open your Aura can read them.
- Aura checks your calendars every 15 minutes. Google, Apple and Outlook can take longer to pass on a change.
- Reminders show up on every open Aura screen. They aren't sent to your phone yet.
- The weather comes from Home Assistant. If you have more than one weather service, Aura uses the one set in your rooms.
- Use Home Assistant's IP address. Names ending in `.local` often don't work inside Docker.
- To change the furniture in a room, edit it in Room Designer and choose **Add to Aura** again, then **Update room**. Devices stay connected where Aura can tell which is which.
- You can also add rooms from files. In Room Designer, open **Presets** and choose **Download**.
- The password isn't encrypted if you open Aura over plain HTTP.
- To move to another computer, connect it there and add your rooms again.

<details>
<summary><b>Something isn't working</b></summary>
<br>

| What you see | What to try |
| :-- | :-- |
| Docker is installed but isn't running | Open Docker Desktop, wait until it's ready, and run `bash setup.sh` again |
| Aura can't find Home Assistant | Check the address in your browser, and use the IP address instead of a name |
| A device says **Not found** | Its name changed in Home Assistant. Choose it again in Setup |
| Setup stopped halfway | Open `setup.log` in the Aura folder. The end says what went wrong |

</details>

<details>
<summary><b>For developers</b></summary>
<br>

Built with React, Three.js and TypeScript. The server needs only Node.js and [ical.js](https://github.com/kewisch/ical.js), which reads the calendars.

| File | What it does |
| :-- | :-- |
| `src/scene/view.ts` | Live 3D view of a room |
| `src/HomePage.tsx` | Today page with the clock, weather and your home |
| `src/Lists.tsx` | To-do, reminders and notes |
| `src/CalendarPanel.tsx` | Month, agenda and the window for adding calendars |
| `server/calendars.ts` | Reading calendar links and keeping them up to date |
| `server/ics.ts` | Time zones and repeating events |
| `src/day.ts` | How those are stored, checked and changed |
| `src/designer.ts` | Finds Room Designer and links to it |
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

`model.ts`, `weather.ts`, `match.ts`, `furniture.ts` and `sky.ts` come from Room Designer. When you add furniture there, copy them across.

To connect without signing in through the browser, set `HA_URL` and `HA_TOKEN` in `.env`.

</details>

<br>

## License

[MIT](LICENSE) © 2026 Siddhesh Salunkhe

<sub>Aura is an independent project. It isn't connected to or endorsed by Home Assistant.</sub>
