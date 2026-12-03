// Ouverture directe d'un dossier de classe : le tableau de bord Finance note la classe visee juste avant de changer de page,
// le Plan comptable la lit a son ouverture et ouvre le dossier. Une demande plus vieille que 20 secondes est ignoree
// (pour qu'une demande oubliee n'ouvre pas un dossier plus tard, au hasard d'un clic dans le menu).
const VALIDITE_MS = 20000;
let demande = null;

export function viserClasse(classId) { demande = classId ? { classId, t: Date.now() } : null; }
export function lireCibleClasse() { return demande && Date.now() - demande.t < VALIDITE_MS ? demande.classId : null; }
export function effacerCibleClasse() { demande = null; }
