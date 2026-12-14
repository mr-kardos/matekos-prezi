// Small helpers shared by the editor's extensions.

/** A number from an attribute / setting, or null when it is empty or not a number. */
export const numOrNull = v => (v === '' || v === null || v === undefined || isNaN(+v)) ? null : +v;
