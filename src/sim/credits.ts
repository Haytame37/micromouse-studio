// Crédits du simulateur. Le moteur IEEE (4 algorithmes, Score MMS, Runs / Temps max), la conversion d'images,
// la validation IEEE et le tableau de bord viennent de l'application de simulation d'un membre de l'équipe
// (final-project/micromouse-app : FastAPI + OpenCV + React), portée ici fonction par fonction.
//
// À compléter avec son nom et son compte GitHub : ils s'affichent alors dans le simulateur et le README.

export const SIM_AUTHOR = {
  name: '',
  github: '',
};

export function simCredit(): string {
  const who = SIM_AUTHOR.name || 'un membre de l\'équipe';
  return `Moteur IEEE, conversion d'images et tableau de bord : conçus par ${who}`;
}
