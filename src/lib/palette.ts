/** The people's colours: readable as text and as a tint in both themes; never red or green — those mean money. */
export const palette = {
	blue: { name: ['Синий', 'כחול'], light: '#2563c9', dark: '#6ea4ff' },
	violet: { name: ['Фиолетовый', 'סגול'], light: '#7c3aed', dark: '#b197fc' },
	pink: { name: ['Розовый', 'ורוד'], light: '#c2337f', dark: '#f27ab9' },
	teal: { name: ['Бирюзовый', 'טורקיז'], light: '#0e8fa8', dark: '#3cc6de' },
	amber: { name: ['Янтарный', 'ענבר'], light: '#b97a00', dark: '#f0b429' },
	indigo: { name: ['Индиго', 'אינדיגו'], light: '#4b55c9', dark: '#8a93f5' }
} as const;
export type PaletteKey = keyof typeof palette;
export const paletteKeys = Object.keys(palette) as PaletteKey[];
export const colorOf = (k: string) => palette[k as PaletteKey] ?? palette.blue;
