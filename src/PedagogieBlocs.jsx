import React, { useState } from "react";
import "./pedagogieVague2.css";
import BandeauLecture from "./BandeauLecture.jsx";
import { peutOuvrir } from "./permissionsCatalog.js";
import { chargerEvolution, chargerAdmissions, chargerDecisions, chargerEnseignants } from "./pedagogieCharge.js";
import { DECISIONS, LIBELLE_DECISION, anneeCourte, fmtEntier, fmtDec, fmtHeures } from "./pedagogieStats.js";
import { useLecture, pl } from "./pedagogieHook.js";

// Blocs du tableau de bord Pedagogie (vague 2). Deux groupes, places a deux endroits du tableau de bord :
//   groupe "suivi" : evolution des effectifs, admissions sur plusieurs annees (sous "Effectif par classe")
//   groupe "fin"   : decisions de fin d'annee, corps enseignant (sous "Resultats scolaires")
// Chaque bloc se lit seul : une panne sur l'un n'efface pas les autres, et elle montre un message avec "Reessayer", jamais un faux chiffre.

function Bloc({ testid, titre, sous, lecture, children }) {
  return (
    <div className="pd-section pg2-bloc" data-testid={testid}>
      <h3>{titre}{sous ? <small>{sous}</small> : null}</h3>
      {lecture.statut === "erreur" && <BandeauLecture erreur={lecture.erreur} onRetry={lecture.reessayer} />}
      {lecture.statut === "charge" && <p className="pg2-attente" data-testid={testid + "-charge"}>{"Chargement…"}</p>}
      {lecture.statut === "ok" && children(lecture.donnees)}
    </div>
  );
}

function Legende({ items }) {
  return <div className="pg2-leg">{items.filter(Boolean).map((x, i) => (React.isValidElement(x) ? React.cloneElement(x, { key: i }) : <span key={i}><i className={x.c} />{x.t}</span>))}</div>;
}

// Colonnes empilees : series = [{ cle, classe }] du bas vers le haut ; lignes = [{ id, nom, total, valeurs:{cle:n}, titre }]
function Colonnes({ testid, lignes, series, hauteur = 170 }) {
  const max = Math.max(1, ...lignes.map((l) => l.total));
  return (
    <div data-testid={testid}>
      <div className="pg2-cols">
        {lignes.map((l) => {
          const pile = Math.round((l.total / max) * hauteur);
          const hauts = series.filter((s) => (l.valeurs[s.cle] || 0) > 0);
          const dernier = hauts.length ? hauts[hauts.length - 1].cle : null;
          return (
            <div className="pg2-col" key={l.id} title={l.titre} role="img" aria-label={l.titre} data-testid={testid + "-" + l.id}>
              <b>{fmtEntier(l.total)}</b>
              <div className="pg2-pile" style={{ height: pile + "px" }}>
                {hauts.map((s) => <i key={s.cle} className={"pg2-seg " + s.classe + (s.cle === dernier ? " haut" : "")} style={{ flex: (l.valeurs[s.cle] || 0) + " 1 0" }} />)}
              </div>
            </div>
          );
        })}
      </div>
      <div className="pg2-axe">{lignes.map((l) => <span key={l.id}>{anneeCourte(l.nom)}</span>)}</div>
    </div>
  );
}

function TableauAnnees({ testid, colonnes, lignes }) {
  return (
    <table className="pg2-table" data-testid={testid}>
      <thead><tr><th>{"Année"}</th>{colonnes.map((c) => <th key={c.cle}>{c.nom}</th>)}</tr></thead>
      <tbody>{lignes.map((l) => <tr key={l.id}><td>{l.nom}</td>{colonnes.map((c) => <td key={c.cle}>{l.cellules[c.cle]}</td>)}</tr>)}</tbody>
    </table>
  );
}

// ------------------------------------------------------------------ evolution des effectifs
function Evolution({ lecteur, annee }) {
  const lecture = useLecture(lecteur, (estActuel) => chargerEvolution({ lecteur, annee, estActuel }), annee.id, "Les chiffres de ce bloc");
  const [tableau, setTableau] = useState(false);
  return (
    <Bloc testid="pg2-evolution" titre="Évolution des effectifs" lecture={lecture}>
      {({ effectifs, remplissage: rem }) => {
        const debut = effectifs.findIndex((e) => e.total > 0);
        if (debut < 0) return <p className="pd-empty">{"Aucun élève assigné à une classe pour le moment."}</p>;
        const serie = effectifs.slice(debut);
        const ecartees = debut;
        const avecAutres = serie.some((e) => e.autres > 0);
        const lignes = serie.map((e) => ({
          id: e.id, nom: e.nom, total: e.total, valeurs: { g: e.garcons, f: e.filles, x: e.autres },
          titre: e.nom + " : " + fmtEntier(e.total) + " élèves (" + fmtEntier(e.garcons) + " garçons, " + fmtEntier(e.filles) + " filles" + (e.autres ? ", " + fmtEntier(e.autres) + " non renseigné" : "") + ")"
        }));
        const series = [{ cle: "g", classe: "a" }, { cle: "f", classe: "b" }, { cle: "x", classe: "c" }];
        return (
          <div className="pg2-deux">
            <div>
              {tableau
                ? <TableauAnnees testid="pg2-evolution-tableau" colonnes={[{ cle: "g", nom: "Garçons" }, { cle: "f", nom: "Filles" }].concat(avecAutres ? [{ cle: "x", nom: "Non renseigné" }] : []).concat([{ cle: "t", nom: "Total" }])}
                  lignes={serie.map((e) => ({ id: e.id, nom: e.nom, cellules: { g: fmtEntier(e.garcons), f: fmtEntier(e.filles), x: fmtEntier(e.autres), t: fmtEntier(e.total) } }))} />
                : <Colonnes testid="pg2-evolution-colonnes" lignes={lignes} series={series} />}
              <Legende items={[{ c: "a", t: "Garçons" }, { c: "b", t: "Filles" }, avecAutres && { c: "c", t: "Non renseigné" }]} />
              <p className="pg2-note">{"Élèves assignés à une classe pendant l'année (anciens élèves compris). Pour l'année en cours : ceux déjà assignés."}{ecartees > 0 ? " Les " + ecartees + " " + pl(ecartees, "année", "années") + " sans élève assigné, au début de l'historique, ne sont pas montrées." : ""}</p>
              <button type="button" className="pg2-lien" data-testid="pg2-evolution-bascule" onClick={() => setTableau(!tableau)}>{tableau ? "Voir le graphique" : "Voir en tableau"}</button>
            </div>
            <div>
              <div className="pg2-sub">{"Par section, année en cours"}</div>
              {rem.sections.length === 0 && <p className="pd-empty" data-testid="pg2-sans-capacite">{"Aucune capacité renseignée pour les classes de cette année."}</p>}
              {rem.sections.map((s) => {
                const pct = s.places > 0 ? Math.min(100, Math.round((s.eleves / s.places) * 100)) : 0;
                return (
                  <div className="pd-bar-row" key={s.id} data-testid={"pg2-section-" + s.id}>
                    <div><strong>{s.nom}</strong></div>
                    <div className="pd-bar"><i className={s.eleves >= s.places ? "plein" : ""} style={{ width: pct + "%" }} /></div>
                    <div style={{ textAlign: "right" }}>{fmtEntier(s.eleves) + " / " + fmtEntier(s.places)}</div>
                  </div>
                );
              })}
              {rem.places > 0 && <p className="pg2-note" data-testid="pg2-remplissage">{"Remplissage de l'école : "}<b>{fmtEntier(rem.occupees) + " places occupées sur " + fmtEntier(rem.places)}</b>{" (" + rem.pct + " %)"}</p>}
              {rem.sansCapacite > 0 && <p className="pg2-note" data-testid="pg2-classes-sans-capacite">{fmtEntier(rem.sansCapacite) + " " + pl(rem.sansCapacite, "classe sans capacité renseignée n'est pas comptée", "classes sans capacité renseignée ne sont pas comptées") + "."}</p>}
            </div>
          </div>
        );
      }}
    </Bloc>
  );
}

// ------------------------------------------------------------------ admissions sur plusieurs annees
function Admissions({ lecteur, annee, voirExamens }) {
  const lecture = useLecture(lecteur, (estActuel) => chargerAdmissions({ lecteur, annee, voirExamens, estActuel }), annee.id + "|" + (voirExamens ? 1 : 0), "Les chiffres de ce bloc");
  const [tableau, setTableau] = useState(false);
  return (
    <Bloc testid="pg2-admissions" titre="Admissions sur plusieurs années" lecture={lecture}>
      {({ admissions, examens }) => {
        const debut = admissions.findIndex((a) => a.admis + a.refuses + a.attente > 0);
        if (debut < 0) return <p className="pd-empty">{"Aucune inscription enregistrée pour le moment."}</p>;
        const serie = admissions.slice(debut);
        const courante = admissions[admissions.length - 1];
        const lignes = serie.map((a) => ({
          id: a.id, nom: a.nom, total: a.decides, valeurs: { a: a.admis, r: a.refuses },
          titre: a.nom + " : " + fmtEntier(a.admis) + " admis, " + fmtEntier(a.refuses) + " refusés" + (a.attente ? ", " + fmtEntier(a.attente) + " en attente" : "")
        }));
        const moy = examens ? serie.filter((a) => examens[a.id]).map((a) => fmtDec(examens[a.id].moyenne, 1) + " (" + anneeCourte(a.nom) + ")") : [];
        const avecMoy = examens && serie.some((a) => examens[a.id]);
        return (
          <div>
            {tableau
              ? <TableauAnnees testid="pg2-admissions-tableau" colonnes={[{ cle: "a", nom: "Admis" }, { cle: "r", nom: "Refusés" }, { cle: "w", nom: "En attente" }].concat(avecMoy ? [{ cle: "m", nom: "Moyenne examen" }] : [])}
                lignes={serie.map((a) => ({ id: a.id, nom: a.nom, cellules: { a: fmtEntier(a.admis), r: fmtEntier(a.refuses), w: fmtEntier(a.attente), m: examens && examens[a.id] ? fmtDec(examens[a.id].moyenne, 1) : "—" } }))} />
              : <Colonnes testid="pg2-admissions-colonnes" lignes={lignes} series={[{ cle: "a", classe: "a" }, { cle: "r", classe: "b" }]} />}
            <Legende items={[{ c: "a", t: "Admis" }, { c: "b", t: "Refusés" },
              moy.length > 0 && <span data-testid="pg2-moyenne-examen">{"Moyenne à l'examen d'admission : " + moy.join(" → ")}</span>,
              courante.attente > 0 && <span data-testid="pg2-attente-courante">{fmtEntier(courante.attente) + " " + pl(courante.attente, "inscription encore en attente", "inscriptions encore en attente")}</span>]} />
            <button type="button" className="pg2-lien" style={{ marginTop: 8 }} data-testid="pg2-admissions-bascule" onClick={() => setTableau(!tableau)}>{tableau ? "Voir le graphique" : "Voir en tableau"}</button>
          </div>
        );
      }}
    </Bloc>
  );
}

// ------------------------------------------------------------------ decisions de fin d'annee
function Decisions({ lecteur, annee }) {
  const lecture = useLecture(lecteur, (estActuel) => chargerDecisions({ lecteur, annee, estActuel }), annee.id, "Les chiffres de ce bloc");
  const [choix, setChoix] = useState(null);
  const classeCss = { admis: "adm", ailleurs: "ail", maintenu: "mai", exclu: "exc" };
  return (
    <Bloc testid="pg2-decisions" titre="Décisions de fin d'année" lecture={lecture}>
      {({ annees, courante }) => {
        const avec = annees.filter((y) => y.total > 0);
        if (!avec.length) return <p className="pd-empty" data-testid="pg2-decisions-vide">{"Aucune décision de fin d'année enregistrée pour " + annees.map((y) => y.nom).join(" ni pour ") + "."}</p>;
        const defaut = avec.slice().sort((x, y) => (y.id === courante) - (x.id === courante))[0];
        const y = avec.find((v) => v.id === choix) || defaut;
        const autres = annees.filter((v) => v.id !== y.id && v.total === 0);
        return (
          <div>
            {avec.length > 1 && (
              <div className="pg2-puces" role="group" aria-label="Année des décisions">
                {avec.slice().reverse().map((v) => <button type="button" key={v.id} className={"pg2-puce" + (v.id === y.id ? " on" : "")} data-testid={"pg2-annee-" + v.id} aria-pressed={v.id === y.id} onClick={() => setChoix(v.id)}>{v.nom}</button>)}
              </div>
            )}
            <p className="pg2-note" style={{ marginTop: 0 }} data-testid="pg2-decisions-annee">{"Année " + y.nom + (autres.length ? " (" + autres.map((v) => v.nom + " : " + (v.id === courante ? "pas encore de décisions" : "aucune décision enregistrée")).join(" ; ") + ")" : "")}</p>
            <div className="pg2-tuiles">
              {DECISIONS.map((k) => <div className={"pg2-tuile " + classeCss[k]} key={k} data-testid={"pg2-tuile-" + k}><b>{fmtEntier(y.tuiles[k])}</b><span>{LIBELLE_DECISION[k]}</span></div>)}
            </div>
            {y.classes.map((c, i) => (
              <div className="pg2-dec" key={c.nom + i} data-testid={"pg2-dec-" + i}>
                <div><strong>{c.nom}</strong></div>
                <div className="pg2-pile-h" title={c.nom + " : " + DECISIONS.map((k) => c[k] + " " + LIBELLE_DECISION[k].toLowerCase()).join(", ")}>
                  {DECISIONS.filter((k) => c[k] > 0).map((k) => <i key={k} className={classeCss[k]} style={{ flex: c[k] + " 1 0" }} />)}
                </div>
                <div className="nb">{DECISIONS.map((k) => c[k]).join(" · ")}</div>
              </div>
            ))}
            <Legende items={[{ c: "adm", t: "Admis" }, { c: "ail", t: "Admis ailleurs" }, { c: "mai", t: "Maintenus" }, { c: "exc", t: "Exclus" }]} />
            <p className="pg2-note">{"Ordre dans les chiffres : admis · admis ailleurs · maintenu · exclu."}
              {y.sansDecision > 0 ? " " + fmtEntier(y.sansDecision) + " " + pl(y.sansDecision, "élève assigné", "élèves assignés") + " en " + y.nom + " " + pl(y.sansDecision, "n'a", "n'ont") + " pas de décision enregistrée." : ""}</p>
          </div>
        );
      }}
    </Bloc>
  );
}

// ------------------------------------------------------------------ corps enseignant
const LIGNES_ENSEIGNANTS = 12;
function Enseignants({ lecteur, annee }) {
  const lecture = useLecture(lecteur, (estActuel) => chargerEnseignants({ lecteur, anneeId: annee.id, estActuel }), annee.id, "Les chiffres de ce bloc");
  const [tout, setTout] = useState(false);
  return (
    <Bloc testid="pg2-enseignants" titre="Corps enseignant" lecture={lecture}>
      {(e) => {
        const liste = tout ? e.enseignants : e.enseignants.slice(0, LIGNES_ENSEIGNANTS);
        const max = Math.max(1, ...e.enseignants.map((x) => x.heures));
        return (
          <div>
            <div className="pg2-grille" style={{ marginBottom: 20 }}>
              <div className="pd-card" data-testid="pg2-ens-actifs"><div className="pd-lbl">{"Enseignants actifs"}</div><div className="pd-val">{fmtEntier(e.nbActifs)}</div><div className="pd-hint">{"avec au moins une matière"}</div></div>
              <div className="pd-card" data-testid="pg2-ens-heures"><div className="pd-lbl">{"Heures par semaine"}</div><div className="pd-val">{fmtDec(e.heures, Number.isInteger(e.heures) ? 0 : 1)}</div><div className="pd-hint">{"toutes classes confondues" + (e.sansHeures > 0 ? " (" + e.sansHeures + " " + pl(e.sansHeures, "matière sans", "matières sans") + " nombre d'heures)" : "")}</div></div>
              <div className="pd-card pg2-carte bad" style={{ cursor: "default" }} data-testid="pg2-ens-sans"><div className="pd-lbl">{"Matières sans enseignant"}</div><div className="pd-val">{fmtEntier(e.sans.matieres)}</div><div className="pd-hint">{e.sans.matieres === 0 ? "Rien à faire ✓" : "à pourvoir" + (e.sans.heures > 0 ? " (" + fmtHeures(e.sans.heures) + " par semaine)" : "")}</div></div>
            </div>
            <div className="pg2-sub">{"Charge hebdomadaire par enseignant"}</div>
            {e.enseignants.length === 0 && <p className="pd-empty">{"Aucun enseignant n'est encore affecté à une matière cette année."}</p>}
            {liste.map((x) => (
              <div className="pg2-ens" key={x.id} data-testid={"pg2-ens-" + x.id}>
                <div><strong>{x.nom}</strong>{!x.actif && <span className="pg2-tag">{"inactif"}</span>}<small>{x.matieres + " " + pl(x.matieres, "matière", "matières") + " · " + x.classes + " " + pl(x.classes, "classe", "classes")}</small></div>
                <div className="pd-bar"><i style={{ width: Math.round((x.heures / max) * 100) + "%" }} /></div>
                <div className="h">{fmtHeures(x.heures)}</div>
              </div>
            ))}
            {e.enseignants.length > LIGNES_ENSEIGNANTS && <button type="button" className="pg2-lien" style={{ marginTop: 8 }} data-testid="pg2-ens-tout" onClick={() => setTout(!tout)}>{tout ? "Réduire la liste" : "Voir les " + e.enseignants.length + " enseignants"}</button>}
          </div>
        );
      }}
    </Bloc>
  );
}

// ------------------------------------------------------------------ assemblage
export default function PedagogieBlocs({ groupe, lecteur, annee, can }) {
  const droit = (page) => !can || peutOuvrir(can, page, "pedagogie");
  if (!lecteur || !annee) return null;
  if (groupe === "suivi") {
    return (
      <>
        <Evolution lecteur={lecteur} annee={annee} />
        <Admissions lecteur={lecteur} annee={annee} voirExamens={droit("examens_admission")} />
      </>
    );
  }
  return (
    <>
      {droit("regles-academiques") && <Decisions lecteur={lecteur} annee={annee} />}
      {droit("matieres") && <Enseignants lecteur={lecteur} annee={annee} />}
    </>
  );
}
