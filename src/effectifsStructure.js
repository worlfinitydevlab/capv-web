// Effectifs (nombre d'eleves) de chaque section, classe et salle d'une annee, pour la page Classes & Sections.
//   - on compte les eleves AFFECTES (affectations actives de l'annee), chaque eleve une seule fois par section / classe / salle ;
//   - un eleve supprime (corbeille) n'est plus compte ;
//   - les eleves d'une classe qui n'ont pas de salle sont comptes dans la classe et dans "sansSalle" (la salle "Salle 1" par defaut
//     d'une classe sans salle les regroupe).
// Lecture seule, par pages de 1000 : le serveur ne renvoie que 1000 lignes d'un coup.
import { lireTout } from "./classeProposee.js";

export const libelleEffectif = (n) => (n || 0) + " élève" + ((n || 0) > 1 ? "s" : "");

// Fonction pure (testable).
//   affectations : [{ student_uuid, class_uuid, room_uuid }]  (actives, de l'annee)
//   classes      : [{ id, section_uuid }]                     (non supprimees, de l'annee)
//   supprimes    : identifiants des eleves supprimes
export function calculerEffectifs(affectations, classes, supprimes) {
  const exclus = new Set(supprimes || []);
  const sectionDe = new Map((classes || []).map((c) => [c.id, c.section_uuid]));
  const parSection = new Map(), parClasse = new Map(), parSalle = new Map(), sansSalle = new Map();
  const tous = new Set();
  const ajouter = (m, cle, id) => { let s = m.get(cle); if (!s) { s = new Set(); m.set(cle, s); } s.add(id); };
  for (const a of affectations || []) {
    if (!sectionDe.has(a.class_uuid) || exclus.has(a.student_uuid)) continue;
    tous.add(a.student_uuid);
    ajouter(parSection, sectionDe.get(a.class_uuid), a.student_uuid);
    ajouter(parClasse, a.class_uuid, a.student_uuid);
    if (a.room_uuid) ajouter(parSalle, a.room_uuid, a.student_uuid);
    else ajouter(sansSalle, a.class_uuid, a.student_uuid);
  }
  const tailles = (m) => { const o = {}; for (const [k, v] of m) o[k] = v.size; return o; };
  return { total: tous.size, sections: tailles(parSection), classes: tailles(parClasse), salles: tailles(parSalle), sansSalle: tailles(sansSalle) };
}

export async function chargerEffectifs(supabase, annee) {
  const [affectations, classes, supprimes] = await Promise.all([
    lireTout((a, b) => supabase.from("assignments").select("id, student_uuid, class_uuid, room_uuid").eq("academic_year_uuid", annee.id).is("deleted_at", null).order("id").range(a, b)),
    lireTout((a, b) => supabase.from("classes").select("id, section_uuid").eq("academic_year_uuid", annee.id).is("deleted_at", null).order("id").range(a, b)),
    lireTout((a, b) => supabase.from("students").select("id").not("deleted_at", "is", null).order("id").range(a, b))
  ]);
  return calculerEffectifs(affectations, classes, supprimes.map((s) => s.id));
}
