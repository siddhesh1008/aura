import type { Report } from '../../src/printer'

/** A message that can be shown as it is. */
export class PrinterProblem extends Error { constructor(readonly code: number, message: string) { super(message) } }

/** What a connector reports each time something changes. The report stays the last known one while the printer is away. */
export interface Update { online: boolean; error: string; model: string; report: Report | null }
export type Settings = Record<string, string>

/** Everything Aura needs from a brand of printer. To support another brand, write one of these and add it to `index.ts`. */
export interface Connector {
  /** Checks what someone typed. Throws a PrinterProblem that explains what is wrong. */
  read(input: any): Settings
  /** Tells one printer from another, so adding it again updates it. */
  key(settings: Settings): string
  /** Keeps a connection open until it is closed, and only ever reads. */
  open(settings: Settings, on: (update: Update) => void): { close(): void }
}
