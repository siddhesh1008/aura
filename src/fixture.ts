import type { Home, HomeRoom } from './home'
import { clampItem, makeItem, TEMPLATES, type ItemType } from './model'

/** Two connected rooms, for the tests only. */
export function testHome(): Home {
  const make = (id: string, name: string, devices: [ItemType, string][]): HomeRoom => {
    const room = { ...TEMPLATES[name]().room, weather: 'weather.home' }
    return { id, room, items: devices.map(([type, entity]) => ({ ...clampItem(makeItem(type), room), id: type, entity })) }
  }
  return {
    daylight: 'auto',
    rooms: [
      make('bedroom', 'Bedroom', [['tableLamp', 'light.bedroom_table_lamp'], ['radiator', 'climate.bedroom']]),
      make('home-office', 'Home office', [['door', 'binary_sensor.home_office_door'], ['tv', 'media_player.office']]),
    ],
  }
}
