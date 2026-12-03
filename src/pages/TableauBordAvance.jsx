import React, { useState, useEffect, useRef, useMemo } from "react";
import "../tableauBordAvance.css";
import { useAuth } from "../AuthContext.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { lireToutes, lireParLots, messageLecture } from "../lectureArgent.js";
import BandeauLecture from "../BandeauLecture.jsx";
import { useYear } from "../YearContext.jsx";
import { useSettings } from "../SettingsContext.jsx";
import { usePermissions } from "../PermissionsContext.jsx";
import { peutOuvrir } from "../permissionsCatalog.js";
import { trierClasses } from "../ordreClasses.js";
import { getSalutation, getMotivation, getPeriodEmoji } from "../smartMessages.js";
import { Colonnes, Barres, Variation, formatNombre } from "../GraphiquesSvg.jsx";
import { viserClasse } from "../cibleClasse.js";
import { cleJour, encaissements, situationFactures, depensesDuMois, anneePrecedente, libelleMois, SOURCES, LIBELLE_SOURCE } from "../financeStats.js";

// Tableau de bord avance (Finance) : une page a part, a cote du tableau de bord d'origine (Dashboard.jsx, inchange).
// Memes cartes (.kpi-card), meme banniere de bienvenue, memes titres de section. Chaque bloc est lu et calcule seul :
// si un bloc ne peut pas etre lu, ses cartes montrent "—" et la bande rouge « Réessayer » apparait en haut : jamais un faux total.

const fmt = (n) => formatNombre(n);
const NB_CLASSES_VISIBLES = 5;

function KpiCard({ id, label, value, hint, color, onOuvrir }) {
  const clic = onOuvrir ? {
    role: "button", tabIndex: 0, onClick: onOuvrir,
    onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOuvrir(); } }
  } : {};
  return (
    <div className="kpi-card" data-carte={id} style={{ borderLeftColor: color || "var(--navy)" }} {...clic}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value" style={{ color: color || "var(--navy)" }}>{value}</div>
      {hint !== undefined && hint !== null && hint !== "" && <div className="kpi-hint">{hint}</div>}
    </div>
  );
}

function Titre({ children }) {
  return <h3 className="tb-section">{children}</h3>;
}

export default function TableauBordAvance({ onNavigate }) {
  const { token, user } = useAuth();
  const { currentYear, years } = useYear();
  const { settings } = useSettings();
  const { can } = usePermissions();
  const [argent, setArgent] = useState({ etat: "chargement" });
  const [factures, setFactures] = useState({ etat: "chargement" });
  const [attente, setAttente] = useState({ etat: "chargement" });
  const [depensesBloc, setDepensesBloc] = useState({ etat: "chargement" });
  const [toutesClasses, setToutesClasses] = useState(false);
  const version = useRef(0);
  const motivation = useMemo(() => getMotivation(), []);   // une phrase par ouverture de la page (elle ne change pas pendant que les chiffres arrivent)

  const charger = async () => {
    if (!currentYear || !token) return;
    const ma = ++version.current;
    const supabase = getAuthedClient(token);
    const an = currentYear.id;
    const auj = cleJour(new Date());   // jour local (Haiti) : "aujourd'hui" change a minuit, pas a 19 h
    const prec = anneePrecedente(years, currentYear);
    const lire = (table, colonnes, filtre) => lireToutes(supabase, table, colonnes, filtre);
    setArgent({ etat: "chargement" }); setFactures({ etat: "chargement" }); setAttente({ etat: "chargement" }); setDepensesBloc({ etat: "chargement" });
    const garder = (promesse, set) => promesse.then(
      (donnees) => { if (ma === version.current) set({ etat: "ok", donnees }); },
      (e) => { if (ma === version.current) set({ etat: "erreur", erreur: messageLecture(e) }); }
    );

    // Les paiements servent a deux blocs (argent encaisse et factures) : une seule lecture
    const paiements = lire("payments", "montant, created_at, academic_year_uuid, facture_uuid", (q) => q.eq("statut", "valide"));
    paiements.catch(() => {});

    const chargerArgent = async () => {
      const [pay, ventes, divers, programmes] = await Promise.all([
        paiements,
        lire("sales", "montant_total, date_emission, academic_year_uuid", (q) => q.neq("statut", "annule")),
        lire("misc_fee_payments", "montant, created_at", (q) => q.eq("statut", "valide")),
        lire("program_payments", "montant, created_at", (q) => q.eq("statut", "valide"))
      ]);
      const enc = encaissements({ paiements: pay, ventes, divers, programmes }, currentYear, prec && prec.id, auj, auj);
      return { enc, auj, precNom: prec ? prec.nom : "" };
    };

    // Les depenses du mois ont leur propre lecture : si elle echoue, l'argent encaisse reste affiche
    const chargerDepenses = async () => {
      const depenses = await lire("expenses", "montant, created_at, statut, caisse_type, academic_year_uuid, categorie", (q) => q.in("statut", ["finalisee", "approuve"]));
      return { auj, depenses: depensesDuMois(depenses, an, auj.slice(0, 7)) };
    };

    const chargerFactures = async () => {
      const [fact, aff, classesBrutes, pay] = await Promise.all([
        lire("client_factures", "id, student_uuid, montant_net, date_echeance, statut", (q) => q.eq("academic_year_uuid", an).neq("statut", "annulee")),
        lire("assignments", "student_uuid, class_uuid", (q) => q.eq("academic_year_uuid", an).is("deleted_at", null)),
        lire("classes", "id, nom, section_uuid", (q) => q.eq("academic_year_uuid", an).is("deleted_at", null)),
        paiements
      ]);
      const classes = await trierClasses(supabase, classesBrutes);
      const fraisClasses = classes.length ? await lireParLots(supabase, "class_fees", "id, class_uuid, statut", "class_uuid", classes.map((c) => c.id)) : [];
      return { situation: situationFactures({ factures: fact, paiements: pay, affectations: aff, classes, fraisClasses }, auj) };
    };

    const chargerAttente = async () => {
      const [exp, clotures] = await Promise.all([
        lire("expenses", "id, montant, statut, caisse_type", (q) => q.in("statut", ["en_attente", "en_attente_finalisation"])),
        lire("clotures_caisse", "id", (q) => q.neq("statut", "verifie"))
      ]);
      const aFinaliser = exp.filter((e) => e.statut === "en_attente_finalisation");
      return {
        aFinaliser: { nb: aFinaliser.length, total: aFinaliser.reduce((s, e) => s + Number(e.montant || 0), 0) },
        aApprouverGrande: exp.filter((e) => e.statut === "en_attente" && e.caisse_type === "grande").length,
        aApprouverPetite: exp.filter((e) => e.statut === "en_attente" && e.caisse_type === "petite").length,
        clotures: (clotures || []).length
      };
    };

    await Promise.all([garder(chargerArgent(), setArgent), garder(chargerFactures(), setFactures), garder(chargerAttente(), setAttente), garder(chargerDepenses(), setDepensesBloc)]);
  };
  useEffect(() => { charger(); }, [token, currentYear && currentYear.id]);

  const etab = (settings && settings.nom_etablissement) || "Collège Adventiste de Pétion-Ville";
  const ouvrir = (page) => { if (onNavigate) onNavigate(page); };
  const droitSur = (page) => !can || peutOuvrir(can, page, "finance");
  const A = argent.etat === "ok" ? argent.donnees : null;
  const F = factures.etat === "ok" ? factures.donnees : null;
  const T = attente.etat === "ok" ? attente.donnees : null;
  const DEP = depensesBloc.etat === "ok" ? depensesBloc.donnees : null;
  const S = F ? F.situation : null;
  const enc = A ? A.enc : null;
  const erreurs = [...new Set([argent, factures, attente, depensesBloc].filter((b) => b.etat === "erreur").map((b) => b.erreur))];
  const valeurDe = (bloc, ok) => (bloc.etat === "ok" ? ok : bloc.etat === "chargement" ? "…" : "—");
  const avecOuvrir = (detail, page, texte = "Ouvrir ›") => [detail, onNavigate && page ? texte : ""].filter(Boolean).join(" - ");

  // A faire : une carte par tache, montree seulement si le role peut ouvrir la page concernee
  const okG = droitSur("expenses_grande"), okP = droitSur("expenses_petite");
  const nbG = T ? T.aApprouverGrande : 0, nbP = T ? T.aApprouverPetite : 0;
  const pageApprobation = okG && (nbG > 0 || !okP || nbP === 0) ? "expenses_grande" : "expenses_petite";
  const partsApprobation = [okG ? "Grande Caisse " + fmt(nbG) : "", okP ? "Petite Caisse " + fmt(nbP) : ""].filter(Boolean).join(" · ");
  const cartes = [
    okG && { id: "finaliser", bloc: attente, page: "expenses_grande", label: "Décaissements à finaliser", nb: T && T.aFinaliser.nb, couleur: "var(--gold)",
      detail: T && T.aFinaliser.nb > 0 ? fmt(T.aFinaliser.total) + " HTG" : "Rien en attente" },
    (okG || okP) && { id: "approuver", bloc: attente, page: pageApprobation, label: "Dépenses à approuver", nb: T && ((okG ? nbG : 0) + (okP ? nbP : 0)), couleur: "var(--gold)",
      detail: T ? partsApprobation : "" },
    droitSur("cloture_caisse") && { id: "clotures", bloc: attente, page: "cloture_caisse", label: "Clôtures à vérifier", nb: T && T.clotures, couleur: "var(--gold)",
      detail: "Dépôt ou vérification requis" },
    droitSur("cashier") && { id: "sans_facture", bloc: factures, page: "cashier", label: "Élèves sans facture", nb: S && S.sansFacture, couleur: "var(--err)",
      detail: "Placés en classe", ouvrirTexte: "Ouvrir la Caisse ›" },
    droitSur("clients") && { id: "retard", bloc: factures, page: "clients", label: "Élèves en retard de paiement", nb: S && S.retard.nbEleves, couleur: "var(--err)",
      detail: S ? fmt(S.retard.montant) + " HTG échus" : "" }
  ].filter(Boolean);
  const total = cartes.reduce((s, c) => s + (c.bloc.etat === "ok" ? Number(c.nb || 0) : 0), 0);
  const totalOk = cartes.every((c) => c.bloc.etat === "ok");
  const totalCharge = cartes.some((c) => c.bloc.etat === "chargement");
  const peutDossier = droitSur("plan_comptable");

  const lignesClasses = S ? S.parClasse.slice().sort((a, b) => b.reste - a.reste) : [];
  const classesMontrees = toutesClasses ? lignesClasses : lignesClasses.slice(0, NB_CLASSES_VISIBLES);
  const ouvrirDossier = (classId) => { if (!classId || !peutDossier) return; viserClasse(classId); ouvrir("plan_comptable"); };
  const hintVariation = (p) => (enc.existeAnPasse ? <Variation pct={p.pct} avant={p.avant} unite=" HTG" libelle="l'an dernier" /> : "Pas d'année précédente à comparer");
  const mois = DEP ? DEP.auj.slice(0, 7) : A ? A.auj.slice(0, 7) : "";

  return (
    <div className="page tb-page">
      <div className="dash-welcome">
        <h2>{getPeriodEmoji()} {user ? getSalutation(user.nom_complet || user.username) : "Bienvenue !"}</h2>
        <p>{motivation}</p>
      </div>
      <div className="page-header">
        <h1 className="page-title">Tableau de bord avancé</h1>
        <p className="page-subtitle">Vue d'ensemble - {etab}{currentYear ? " - Année " + currentYear.nom : ""}</p>
      </div>
      <BandeauLecture erreur={erreurs.join(" ")} onRetry={charger} />
      {!currentYear && <div className="dash-placeholder"><p>Choisissez une année de travail en haut à droite pour voir les chiffres.</p></div>}

      {currentYear && (
      <>
      <Titre>À faire{onNavigate ? " (cliquer pour ouvrir la page)" : ""}</Titre>
      {cartes.length === 0 ? (
        <div className="dash-placeholder"><p>Aucune tâche de suivi ne correspond à vos droits d'accès.</p></div>
      ) : (
        <div className="kpi-grid">
          {cartes.map((c) => {
            const nb = c.bloc.etat === "ok" ? Number(c.nb || 0) : null;
            return (
              <KpiCard key={c.id} id={c.id} label={c.label}
                value={nb === null ? valeurDe(c.bloc) : fmt(nb)}
                color={nb === 0 ? "var(--ok)" : c.couleur}
                hint={avecOuvrir(c.detail, c.page, c.ouvrirTexte)}
                onOuvrir={onNavigate ? () => ouvrir(c.page) : undefined} />
            );
          })}
          <KpiCard id="total" label="Total à faire" value={totalOk ? fmt(total) : totalCharge ? "…" : "—"} color="var(--navy)" hint="Toutes tâches confondues" />
        </div>
      )}

      <Titre>Argent encaissé</Titre>
      <div className="kpi-grid">
        <KpiCard id="auj" label="Aujourd'hui" value={enc ? fmt(enc.jour.valeur) + " HTG" : valeurDe(argent)} color="var(--ok)" hint={enc ? hintVariation(enc.jour) : ""} />
        <KpiCard id="semaine" label="Cette semaine" value={enc ? fmt(enc.semaine.valeur) + " HTG" : valeurDe(argent)} color="var(--accent-light)" hint={enc ? hintVariation(enc.semaine) : ""} />
        <KpiCard id="mois" label="Ce mois" value={enc ? fmt(enc.mois.valeur) + " HTG" : valeurDe(argent)} color="var(--navy)" hint={enc ? hintVariation(enc.mois) : ""} />
      </div>
      <div className="kpi-card tb-carte" data-carte="graphique" style={{ borderLeftColor: "var(--navy)" }}>
        <div className="kpi-label tb-carte-titre">
          {"Mois par mois : année " + (currentYear ? currentYear.nom : "")}
          <span className="tb-carte-aide">frais scolaires, ventes du magasin, frais divers et programmes · survolez une colonne pour le détail</span>
        </div>
        {argent.etat === "chargement" && <div className="tb-chargement">Chargement...</div>}
        {argent.etat === "erreur" && <div className="tb-erreur-bloc">Ces chiffres n'ont pas pu être lus. Utilisez « Réessayer » en haut de la page.</div>}
        {enc && (
          <Colonnes
            titre="Argent encaissé mois par mois"
            points={enc.serie.map((s) => ({ cle: s.mois, libelle: libelleMois(s.mois), valeur: s.total, repere: s.avant, details: SOURCES.map((k) => ({ nom: LIBELLE_SOURCE[k], valeur: s.parSource[k] })) }))}
            nomValeur={"Année " + (currentYear ? currentYear.nom : "")} nomRepere={A.precNom ? "Année " + A.precNom : "L'an dernier"} unite=" HTG" />
        )}
      </div>

      <Titre>Reste à recevoir</Titre>
      <div className="kpi-grid">
        <KpiCard id="reste" label="Reste à recevoir" value={S ? fmt(S.reste) + " HTG" : valeurDe(factures)} color="var(--gold)" hint="Factures de l'année moins les paiements" />
        <KpiCard id="paye" label="Déjà payé" value={S ? fmt(S.paye) + " HTG" : valeurDe(factures)} color="var(--ok)" hint={S ? (S.taux !== null ? Math.round(S.taux) + " % des factures" : "Aucune facture cette année") : ""} />
        <KpiCard id="debiteurs" label="Élèves débiteurs" value={S ? fmt(S.debiteurs) : valeurDe(factures)} color="var(--err)" hint="Avec un solde impayé" />
      </div>
      <div className="kpi-card tb-carte" data-carte="classes" style={{ borderLeftColor: "var(--gold)" }}>
        <div className="kpi-label tb-carte-titre">
          Par classe : reste à payer et part déjà payée
          <span className="tb-carte-aide">{peutDossier ? "cliquer une classe ouvre son dossier" : "la barre rouge montre la part encore à payer"}</span>
        </div>
        {factures.etat === "chargement" && <div className="tb-chargement">Chargement...</div>}
        {factures.etat === "erreur" && <div className="tb-erreur-bloc">Ces chiffres n'ont pas pu être lus. Utilisez « Réessayer » en haut de la page.</div>}
        {S && lignesClasses.length === 0 && <div className="tb-vide">Aucune facture pour cette année.</div>}
        {S && lignesClasses.length > 0 && (
          <>
            <Barres couleur="var(--err)" unite=" HTG"
              lignes={classesMontrees.map((l) => ({
                cle: l.id || "sans-classe", nom: l.nom, valeur: l.reste,
                pct: l.facture > 0 ? (l.reste / l.facture) * 100 : 0,
                sousValeur: l.taux !== null ? Math.round(l.taux) + " % payé" : "",
                onClick: peutDossier && l.id ? () => ouvrirDossier(l.id) : undefined
              }))} />
            {lignesClasses.length > NB_CLASSES_VISIBLES && (
              <button type="button" className="tb-lien" onClick={() => setToutesClasses(!toutesClasses)}>
                {toutesClasses ? "Voir moins ‹" : "Voir les " + lignesClasses.length + " classes ›"}
              </button>
            )}
          </>
        )}
      </div>

      <Titre>Dépenses du mois par catégorie{mois ? " (" + libelleMois(mois) + ")" : ""}</Titre>
      <div className="kpi-card tb-carte" data-carte="depenses" style={{ borderLeftColor: "var(--err)" }}>
        <div className="kpi-label tb-carte-titre">
          Grande Caisse : dépenses approuvées ou finalisées
          {DEP && <span className="tb-carte-aide">{"total du mois : " + fmt(DEP.depenses.total) + " HTG"}</span>}
        </div>
        {depensesBloc.etat === "chargement" && <div className="tb-chargement">Chargement...</div>}
        {depensesBloc.etat === "erreur" && <div className="tb-erreur-bloc">Ces chiffres n'ont pas pu être lus. Utilisez « Réessayer » en haut de la page.</div>}
        {DEP && DEP.depenses.categories.length === 0 && <div className="tb-vide">Aucune dépense approuvée ce mois-ci.</div>}
        {DEP && DEP.depenses.categories.length > 0 && (
          <Barres couleur="var(--err)" unite=" HTG"
            lignes={DEP.depenses.categories.map((c) => ({ cle: c.nom, nom: c.nom, valeur: c.montant, sansBarre: c.regroupe, aide: c.regroupe ? "plusieurs catégories regroupées" : "" }))} />
        )}
      </div>
      </>
      )}
    </div>
  );
}
