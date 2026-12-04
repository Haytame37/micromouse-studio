// Labyrinthes de compétition réels (format .txt du simulateur mms), fournis par l'équipe.
// Origine : archive publique de labyrinthes Micromouse, github.com/micromouseonline/mazefiles.

import { parseTxt, type Grid } from '../core/grid.ts';

const files = import.meta.glob('./mazes/*.txt', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const LABELS: Record<string, string> = {
  uk2019f: 'UK 2019 · finale',
  uk2018f: 'UK 2018 · finale',
  uk2018q: 'UK 2018 · qualifications',
  uk2017f: 'UK 2017 · finale',
  uk2017q: 'UK 2017 · qualifications',
  uk2016q: 'UK 2016 · qualifications',
  AAMC24Maze: 'All America (AAMC) 2024',
  AAMC23Maze: 'All America (AAMC) 2023',
  AAMC22Maze: 'All America (AAMC) 2022',
  AAMC18Maze: 'All America (AAMC) 2018',
  AAMC16Maze: 'All America (AAMC) 2016',
  AAMC15Maze: 'All America (AAMC) 2015',
  japan2008hef: 'Japon 2008 · demi-format 32 × 32',
};

export interface Sample {
  id: string;
  label: string;
  load(): Grid;
}

export const SAMPLES: Sample[] = Object.keys(LABELS)
  .map((id) => {
    const text = files[`./mazes/${id}.txt`];
    return text ? { id, label: LABELS[id], load: () => parseTxt(text, LABELS[id]) } : null;
  })
  .filter((s): s is Sample => s !== null);
