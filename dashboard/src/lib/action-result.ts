/** What a save or decision says back: shown beside the control that made it. */
export type ActionResult = { ok: true; message: string } | { ok: false; message: string };
