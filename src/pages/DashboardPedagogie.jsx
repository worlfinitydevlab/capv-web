import React, { useState, useEffect, useMemo } from "react";
import { useAuth } from "../AuthContext.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { useYear } from "../YearContext.jsx";
import { useSettings } from "../SettingsContext.jsx";
import { getSalutation, getMotivation, getPeriodEmoji } from "../smartMessages.js";
import { usePermissions } from "../PermissionsContext.jsx";
import { peutOuvrir } from "../permissionsCatalog.js";
import PageSuspense from "../PageSuspense.jsx";
import { pageLazy } from "../pageLazy.js";
import BandeauLecture from "../BandeauLecture.jsx";
import PedagogieAFaire from "../PedagogieAFaire.jsx";
import { creerLecteurPedagogie } from "../pedagogieCharge.js";
import { messageLectureBloc } from "../pedagogieHook.js";

// Resultats scolaires : charge a part (calculs lourds), seulement pour les roles qui peuvent ouvrir Notes & Evaluations
const ResultatsScolaires = pageLazy(() => import("../ResultatsScolaires.jsx"));
// Evolution des effectifs, admissions, decisions de fin d'annee, corps enseignant : charges a part, apres les chiffres du haut
const PedagogieBlocs = pageLazy(() => import("../PedagogieBlocs.jsx"));

export default function DashboardPedagogie({ onNavigate }) {
  const { token, user } = useAuth();
  const { currentYear } = useYear();
  const { settings } = useSettings();
  const { can } = usePermissions();
  const voirResultats = !can || peutOuvrir(can, "notes", "pedagogie");
  const voirEnseignants = !can || peutOuvrir(can, "matieres", "pedagogie");
  const etab = (settings && settings.nom_etablissement) || "Établissement";
  const [d, setD] = useState(null);
  const [erreur, setErreur] = useState("");
  const [essai, setEssai] = useState(0);
  // lecteur partage par les nouveaux blocs : une meme table n'est lue qu'une fois
  const lecteur = useMemo(() => (token && currentYear ? creerLecteurPedagogie(getAuthedClient(token), "web") : null), [token, currentYear, essai]);

  useEffect(() => {
    if (!currentYear || !token) return;
    let annule = false;
    setErreur("");
    setD((avant) => (avant && avant.anneeId === currentYear.id ? avant : null));   // jamais les chiffres d'une autre annee
    (async () => {
      const sb = getAuthedClient(token);
      // une lecture qui echoue LEVE une erreur (message + "Reessayer") : jamais un chiffre faux calcule sur des lignes manquantes
      const verifie = (r) => { if (r && r.error) throw new Error(r.error.message || String(r.error)); return r; };
      const compte = (q) => q.then((r) => verifie(r).count || 0);
      const toutes = async (mk) => { const out = []; for (let p = 0; p < 50; p++) { const r = verifie(await mk().range(p * 1000, p * 1000 + 999)); const l = (r && r.data) || []; out.push(...l); if (l.length < 1000) break; } return out; };
      const actifs = () => sb.from("students").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("statut", "actif");
      const [eleves, garcons, filles, assignes, attente, admis, refuses, cls] = await Promise.all([
        compte(actifs()),
        compte(actifs().eq("sexe", "M")),
        compte(actifs().eq("sexe", "F")),
        toutes(() => sb.from("assignments").select("student_uuid").eq("academic_year_uuid", currentYear.id).is("deleted_at", null)),
        compte(sb.from("inscriptions").select("id", { count: "exact", head: true }).eq("academic_year_uuid", currentYear.id).is("deleted_at", null).eq("statut_inscription", "en_attente_examen")),
        compte(sb.from("inscriptions").select("id", { count: "exact", head: true }).eq("academic_year_uuid", currentYear.id).is("deleted_at", null).eq("statut_inscription", "admis")),
        compte(sb.from("inscriptions").select("id", { count: "exact", head: true }).eq("academic_year_uuid", currentYear.id).is("deleted_at", null).eq("statut_inscription", "refuse")),
        sb.from("classes").select("id, nom, capacite").eq("academic_year_uuid", currentYear.id).is("deleted_at", null).order("nom").then((r) => verifie(r).data || [])
      ]);
      const classes = await Promise.all(cls.map(async (c) => ({
        ...c,
        effectif: new Set((await toutes(() => sb.from("assignments").select("student_uuid").eq("class_uuid", c.id).eq("academic_year_uuid", currentYear.id).is("deleted_at", null))).map((x) => x.student_uuid)).size
      })));
      const idsAssignes = new Set(assignes.map((x) => x.student_uuid));
      const actifsIds = await toutes(() => sb.from("students").select("id").is("deleted_at", null).eq("statut", "actif"));
      const nbAssignes = actifsIds.filter((s) => idsAssignes.has(s.id)).length;
      if (!annule) setD({ anneeId: currentYear.id, eleves_actifs: eleves, garcons, filles, sans_sexe: Math.max(0, eleves - garcons - filles), assignes: nbAssignes, a_assigner: actifsIds.length - nbAssignes, en_attente: attente, admis, refuses, classes });
    })().catch((e) => { if (!annule) { setD(null); setErreur(messageLectureBloc(e, "Les chiffres du tableau de bord")); } });
    return () => { annule = true; };
  }, [currentYear, token, essai]);

  const n = (v) => Number(v || 0).toLocaleString();
  const classes = (d && d.classes) || [];

  return (
    <div className="page">
      <div className="dash-welcome">
        <h2>{getPeriodEmoji()} {user ? getSalutation(user.nom_complet) : "Bienvenue !"}</h2>
        <p>{getMotivation()}</p>
      </div>
      <div className="page-header">
        <h1 className="page-title">{"Tableau de bord pédagogique"}</h1>
        <p className="page-subtitle">{etab}{currentYear ? " - Année " + currentYear.nom : ""}</p>
      </div>

      {!currentYear && <div className="pd-section"><p className="pd-empty">{"Aucune année académique active."}</p></div>}

      {currentYear && erreur && <div className="pd-section pg2-bloc" data-testid="pg2-erreur"><BandeauLecture erreur={erreur} onRetry={() => setEssai((n) => n + 1)} /></div>}

      {currentYear && !erreur && <PedagogieAFaire d={d} lecteur={lecteur} anneeId={currentYear.id} can={can} onNavigate={onNavigate} />}

      {currentYear && d && (
        <>
          <div className="pd-grid">
            <div className="pd-card"><div className="pd-lbl">{"Élèves actifs"}</div><div className="pd-val">{n(d.eleves_actifs)}</div><div className="pd-hint">{n(d.garcons) + " garçons / " + n(d.filles) + " filles" + (d.sans_sexe > 0 ? " / " + n(d.sans_sexe) + " non renseigné" : "")}</div></div>
            <div className="pd-card"><div className="pd-lbl">{"Assignés à une classe"}</div><div className="pd-val">{n(d.assignes)}</div><div className="pd-hint">{"cette année"}</div></div>
            <div className="pd-card"><div className="pd-lbl">{"À assigner"}</div><div className="pd-val">{n(d.a_assigner)}</div><div className="pd-hint">{"élèves sans classe"}</div></div>
            <div className="pd-card"><div className="pd-lbl">{"Classes"}</div><div className="pd-val">{n(classes.length)}</div><div className="pd-hint">{"cette année"}</div></div>
          </div>

          <div className="pd-section">
            <h3>{"Inscriptions et admissions"}</h3>
            <div className="pd-pipe">
              <div className="pd-pill att"><b>{n(d.en_attente)}</b><span>{"En attente d'examen"}</span></div>
              <div className="pd-pill adm"><b>{n(d.admis)}</b><span>{"Admis"}</span></div>
              <div className="pd-pill ref"><b>{n(d.refuses)}</b><span>{"Refusés"}</span></div>
            </div>
          </div>

          <div className="pd-section">
            <h3>{"Effectif par classe"}</h3>
            {classes.length === 0 && <p className="pd-empty">{"Aucune classe pour cette année."}</p>}
            {classes.map((c) => {
              const cap = Number(c.capacite) || 0;
              const pct = cap > 0 ? Math.min(100, Math.round((c.effectif / cap) * 100)) : Math.min(100, c.effectif * 3);
              return (
                <div className="pd-bar-row" key={c.id}>
                  <div><strong>{c.nom}</strong></div>
                  <div className="pd-bar"><i className={cap > 0 && c.effectif >= cap ? "plein" : ""} style={{ width: pct + "%" }} /></div>
                  <div style={{ textAlign: "right" }}>{c.effectif + (cap > 0 ? " / " + cap : "")}</div>
                </div>
              );
            })}
          </div>

          <PageSuspense cle="pedagogie-suivi"><PedagogieBlocs groupe="suivi" lecteur={lecteur} annee={currentYear} can={can} /></PageSuspense>
        </>
      )}

      {currentYear && voirResultats && <PageSuspense cle="resultats-scolaires"><ResultatsScolaires voirEnseignants={voirEnseignants} /></PageSuspense>}

      {currentYear && d && <PageSuspense cle="pedagogie-fin"><PedagogieBlocs groupe="fin" lecteur={lecteur} annee={currentYear} can={can} /></PageSuspense>}
    </div>
  );
}
