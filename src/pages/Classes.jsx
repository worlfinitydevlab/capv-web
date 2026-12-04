import React, { useState, useEffect } from "react";
import { useAuth } from "../AuthContext.jsx";
import { useDroit } from "../PermissionsContext.jsx";
import { getAuthedClient, EDGE_FUNCTION_URL, SUPABASE_ANON_KEY } from "../supabaseClient.js";
import { useYear } from "../YearContext.jsx";
import { verifierSection, verifierClasse, verifierSalle, demanderDoublon } from "../doublons.js";
import StudentProfile from "../components/StudentProfile.jsx";
import RetraitAssignation from "../components/RetraitAssignation.jsx";
import CopierStructure from "../components/CopierStructure.jsx";
import FraisEleves from "../components/FraisEleves.jsx";
import ModifierFrais from "../components/ModifierFrais.jsx";
import { fraisEnDesaccord } from "../regularisationFactures.js";
import { compterPaiementsDuFrais } from "../paiementsFrais.js";
import { chargerEffectifs, libelleEffectif } from "../effectifsStructure.js";
import { planFacturationClasse, facturerElevesManquants } from "../accountingHelpers.js";
import { useVerrou } from "../verrouEnvoi.js";
import { useAccesPour } from "../accesSpecial/accesSpecialStore.js";
import ConfirmationAccesSpecial from "../accesSpecial/ConfirmationAccesSpecial.jsx";

// Tri des classes selon l'ordre defini dans Regles academiques (table class_order) ; les autres a la fin, par ordre alphabetique
async function trierParOrdre(supabase, liste) {
  try {
    const { data: reglages } = await supabase.from("pedagogie_reglages").select("valeur").eq("cle", "ordre_classes").is("deleted_at", null).limit(1);
    let noms = [];
    try { noms = JSON.parse((reglages && reglages[0] && reglages[0].valeur) || "[]"); } catch (e) { noms = []; }
    const rang = new Map((Array.isArray(noms) ? noms : []).map((n, i) => [String(n || "").trim().toLowerCase(), i + 1]));
    const cle = (c) => { const r = rang.get(String(c.nom || "").trim().toLowerCase()); return r === undefined || Number.isNaN(r) ? Infinity : r; };
    return [...liste].sort((a, b) => {
      const ra = cle(a), rb = cle(b);
      if (ra !== rb) return ra === Infinity ? 1 : rb === Infinity ? -1 : ra - rb;
      return String(a.nom || "").localeCompare(String(b.nom || ""), "fr", { numeric: true });
    });
  } catch (e) { return liste; }
}

// Tri des sections : une section prend le rang de sa classe la mieux placee dans l'ordre de Regles academiques
async function trierSectionsParOrdre(supabase, sections, annee) {
  try {
    const { data: reglages } = await supabase.from("pedagogie_reglages").select("valeur").eq("cle", "ordre_classes").is("deleted_at", null).limit(1);
    let noms = [];
    try { noms = JSON.parse((reglages && reglages[0] && reglages[0].valeur) || "[]"); } catch (e) { noms = []; }
    const rang = new Map((Array.isArray(noms) ? noms : []).map((n, i) => [String(n || "").trim().toLowerCase(), i + 1]));
    const { data: cls } = await supabase.from("classes").select("nom, section_uuid").eq("academic_year_uuid", annee.id).is("deleted_at", null);
    const meilleur = new Map();
    for (const c of cls || []) {
      const r = rang.get(String(c.nom || "").trim().toLowerCase());
      if (r === undefined) continue;
      if (!meilleur.has(c.section_uuid) || r < meilleur.get(c.section_uuid)) meilleur.set(c.section_uuid, r);
    }
    const cle = (s) => (meilleur.has(s.id) ? meilleur.get(s.id) : Infinity);
    return [...sections].sort((a, b) => {
      const ra = cle(a), rb = cle(b);
      if (ra !== rb) return ra === Infinity ? 1 : rb === Infinity ? -1 : ra - rb;
      return String(a.nom || "").localeCompare(String(b.nom || ""), "fr", { numeric: true });
    });
  } catch (e) { return sections; }
}

// Combien d'eleves sont encore places (affectations actives) dans une salle, une classe ou toutes les classes d'une section ?
async function elevesPlaces(supabase, type, id) {
  let q = supabase.from("assignments").select("id", { count: "exact", head: true }).is("deleted_at", null);
  if (type === "salle") q = q.eq("room_uuid", id);
  else if (type === "classe") q = q.eq("class_uuid", id);
  else {
    const { data: cls, error: e1 } = await supabase.from("classes").select("id").eq("section_uuid", id).is("deleted_at", null);
    if (e1) throw e1;
    const ids = (cls || []).map((c) => c.id);
    if (!ids.length) return 0;
    q = q.in("class_uuid", ids);
  }
  const { count, error: e } = await q;
  if (e) throw e;
  return count || 0;
}
const refusSuppression = (type, nb) => "Suppression refusée : " + nb + " élève(s) sont encore placés " + (type === "salle" ? "dans cette salle" : type === "classe" ? "dans cette classe" : "dans les classes de cette section") + ". Retirez-les ou déplacez-les d'abord (page Assignations).";

export default function Classes() {
  const { token, user } = useAuth();
  const { currentYear: year } = useYear();
  const dStructure = useDroit("classes");
  const dFrais = useDroit("class_fees");
  const dAssignation = useDroit("assignments");
  const accesStructure = useAccesPour("suppression_section_classe");
  const accesFrais = useAccesPour("suspension_frais_classe");
  const accesRetrait = useAccesPour("retrait_assignation");
  const [view, setView] = useState("sections");
  const [sections, setSections] = useState([]);
  const [classes, setClasses] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [roomStudents, setRoomStudents] = useState([]);
const [modeEleves, setModeEleves] = useState(() => { try { return localStorage.getItem("capv_mode_eleves") === "liste" ? "liste" : "cartes"; } catch (e) { return "cartes"; } });
const changerModeEleves = (m) => { setModeEleves(m); try { localStorage.setItem("capv_mode_eleves", m); } catch (e) { /* ignore */ } };
  const [fees, setFees] = useState([]);
  const [selSection, setSelSection] = useState(null);
  const [selClass, setSelClass] = useState(null);
  const [selRoom, setSelRoom] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [profileId, setProfileId] = useState(null);
  const [retrait, setRetrait] = useState(null);
  const [copieOuverte, setCopieOuverte] = useState(false);
  const [infoSalle, setInfoSalle] = useState("");
  const [effectifs, setEffectifs] = useState(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [mNom, setMNom] = useState("");
  const [mDesc, setMDesc] = useState("");
  const [saving, setSaving] = useState(false);

  const [showFees, setShowFees] = useState(null);
  const [fraisVoir, setFraisVoir] = useState(null);   // frais dont on regarde les eleves et leurs transactions
  const [feeName, setFeeName] = useState("");
  const [feeAmount, setFeeAmount] = useState("");
  const [feeCur, setFeeCur] = useState("HTG");
  const [feeDate, setFeeDate] = useState("");
  const [modifFrais, setModifFrais] = useState(null);   // { frais, miseEnAccord } : fenetre « Modifier le frais »
  const [desaccords, setDesaccords] = useState({});     // { [fraisId]: nombre de factures qui ne correspondent plus au frais }
  const [infoFrais, setInfoFrais] = useState("");
  const [erreurFrais, setErreurFrais] = useState("");
  // Facturation des eleves deja places (frais configures apres leur placement)
  const [planFrais, setPlanFrais] = useState(null);
  const [confirmerFact, setConfirmerFact] = useState(false);
  const [progFact, setProgFact] = useState(null);
  const [resFact, setResFact] = useState(null);
  const [envoiFact, garderFact] = useVerrou();
  const [envoiFrais, garderFrais] = useVerrou();

  const [feeAction, setFeeAction] = useState(null);
  const [feePassword, setFeePassword] = useState("");
  const [feeError, setFeeError] = useState("");

  const [dualAction, setDualAction] = useState(null);
  const [dualCreds, setDualCreds] = useState({ username: "", password: "" });
  const [dualError, setDualError] = useState("");

  const verifyCredentials = async (username, password) => {
    const r = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "apikey": SUPABASE_ANON_KEY, "Authorization": "Bearer " + SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ username, password })
    });
    const d = await r.json();
    if (!r.ok) return { ok: false, error: d.error || "Mot de passe incorrect" };
    return { ok: true };
  };

  // Effectifs : jamais bloquant ; si la lecture echoue, la page marche comme avant, sans les chiffres.
  const majEffectifs = async (y) => {
    if (!y) return;
    try { setEffectifs(await chargerEffectifs(getAuthedClient(token), y)); } catch (e) { /* les effectifs sont un plus */ }
  };
  const loadSections = async (y) => {
    if (!y) return;
    majEffectifs(y);
    const supabase = getAuthedClient(token);
    const { data, error: e } = await supabase.from("sections").select("*").eq("academic_year_uuid", y.id).is("deleted_at", null).order("nom");
    if (e) { setError(e.message); return; }
    setSections(await trierSectionsParOrdre(supabase, data || [], y));
  };
  const loadClasses = async (section) => {
    majEffectifs(year);
    const supabase = getAuthedClient(token);
    const { data, error: e } = await supabase.from("classes").select("*").eq("section_uuid", section.id).is("deleted_at", null).order("nom");
    if (e) { setError(e.message); return; }
    setClasses(await trierParOrdre(supabase, data || []));
  };
  const loadRooms = async (cls) => {
    majEffectifs(year);
    const supabase = getAuthedClient(token);
    const { data, error: e } = await supabase.from("rooms").select("*").eq("class_uuid", cls.id).is("deleted_at", null).order("nom");
    if (e) { setError(e.message); return; }
    setRooms((data || []).length === 0 ? [{ id: "__defaut__", nom: "Salle 1", description: "Salle par defaut", virtuelle: true }] : data);
  };
  const loadRoomStudents = async (room) => {
    const supabase = getAuthedClient(token);
    let qa = supabase.from("assignments").select("student_uuid").is("deleted_at", null);
qa = room.virtuelle ? qa.eq("class_uuid", selClass.id).is("room_uuid", null).eq("academic_year_uuid", year.id) : qa.eq("room_uuid", room.id);
const { data: assigns } = await qa;
    const ids = (assigns || []).map((a) => a.student_uuid);
    if (ids.length === 0) { setRoomStudents([]); return; }
    const { data } = await supabase.from("students").select("id, matricule, nom, prenom, photo, sexe").in("id", ids).is("deleted_at", null).order("nom");
    setRoomStudents(data || []);
  };
  const loadFees = async (cls) => {
    const supabase = getAuthedClient(token);
    const { data, error: e } = await supabase.from("class_fees").select("*").eq("class_uuid", cls.id).order("created_at");
    if (e) { setError(e.message); return; }
    setFees(data || []);
    majDesaccords(data || []);
  };
  // Factures qui ne correspondent plus au frais (nom, montant, echeance) : jamais bloquant, la liste des frais s'affiche toujours
  const majDesaccords = async (liste) => {
    if (!dFrais.modifier || !year || liste.length === 0) { setDesaccords({}); return; }
    try { setDesaccords(await fraisEnDesaccord(getAuthedClient(token), liste)); } catch (e) { setDesaccords({}); }
  };

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      setError("");
      setEffectifs(null);
      if (year) await loadSections(year);
      setLoading(false);
    };
    init();
  }, [token, year]);

  const openSection = async (s) => { setSelSection(s); setView("classes"); setLoading(true); await loadClasses(s); setLoading(false); };
  const openClass = async (c) => { setSelClass(c); setView("rooms"); setLoading(true); await loadRooms(c); setLoading(false); };
  const openRoom = async (r) => { setSelRoom(r); setInfoSalle(""); setView("students"); setLoading(true); await loadRoomStudents(r); setLoading(false); };
  const backToSections = () => { setView("sections"); setSelSection(null); setSelClass(null); setSelRoom(null); loadSections(year); };
  const backToClasses = () => { setView("classes"); setSelClass(null); setSelRoom(null); loadClasses(selSection); };
  const backToRooms = () => { setView("rooms"); setSelRoom(null); setInfoSalle(""); loadRooms(selClass); };
  const demanderRetrait = (s, e) => {
    e.stopPropagation();
    if (!dAssignation.annuler && !accesRetrait) return;
    setRetrait({
      student_id: s.id, nom_complet: ((s.prenom || "") + " " + (s.nom || "")).trim(), matricule: s.matricule,
      class_id: selClass.id, classe_nom: selClass.nom, room_id: selRoom && !selRoom.virtuelle ? selRoom.id : null, salle_nom: selRoom ? selRoom.nom : ""
    });
  };

  const openModal = () => { setMNom(""); setMDesc(""); setError(""); setModalOpen(true); };

  const submitModal = async () => {
    setError("");
    if (!dStructure.creer) { setError("Tu n'as pas le droit de creer ici."); return; }
    if (!mNom.trim()) { setError("Le nom est requis"); return; }
    setSaving(true);
    try {
      const supabase = getAuthedClient(token);
      if (view === "sections") {
        { const dblMsg = await verifierSection(supabase, mNom, year.id); if (dblMsg && !(await demanderDoublon(dblMsg))) { setSaving(false); return; } }
        const { error: e } = await supabase.from("sections").insert({ nom: mNom, description: mDesc || null, academic_year_uuid: year.id, modified_by: user.username });
        if (e) throw e;
        setModalOpen(false); loadSections(year);
      } else if (view === "classes") {
        { const dblMsg = await verifierClasse(supabase, mNom, year.id); if (dblMsg && !(await demanderDoublon(dblMsg))) { setSaving(false); return; } }
        const { error: e } = await supabase.from("classes").insert({ nom: mNom, description: mDesc || null, section_uuid: selSection.id, academic_year_uuid: year.id, modified_by: user.username });
        if (e) throw e;
        setModalOpen(false); loadClasses(selSection);
      } else if (view === "rooms") {
        { const dblMsg = await verifierSalle(supabase, mNom, selClass.id); if (dblMsg && !(await demanderDoublon(dblMsg))) { setSaving(false); return; } }
        const premiereSalle = !rooms.some((x) => !x.virtuelle);
const { data: nouvelleSalle, error: e } = await supabase.from("rooms").insert({ nom: mNom, description: mDesc || null, class_uuid: selClass.id, modified_by: user.username }).select("id").single();
if (!e && premiereSalle && nouvelleSalle) {
  await supabase.from("assignments").update({ room_uuid: nouvelleSalle.id, modified_by: user.username }).eq("class_uuid", selClass.id).eq("academic_year_uuid", year.id).is("room_uuid", null).is("deleted_at", null);
}
        if (e) throw e;
        setModalOpen(false); loadRooms(selClass);
      }
    } catch (e) { setError(e.message || "Erreur"); }
    setSaving(false);
  };

  const requestDelSection = (s, e) => { e.stopPropagation(); if (!dStructure.annuler && !accesStructure) return; setDualAction({ type: "section", target: s }); setDualCreds({ username: "", password: "" }); setDualError(""); };
  const requestDelClass = (c, e) => { e.stopPropagation(); if (!dStructure.annuler && !accesStructure) return; setDualAction({ type: "classe", target: c }); setDualCreds({ username: "", password: "" }); setDualError(""); };
  const deleteRoom = async (r, e) => {
    e.stopPropagation();
    if (!dStructure.annuler) return;
    const supabase = getAuthedClient(token);
    setError("");
    try {
      const nb = await elevesPlaces(supabase, "salle", r.id);
      if (nb > 0) { setError(refusSuppression("salle", nb)); return; }
    } catch (er) { setError("Impossible de vérifier les élèves placés : " + ((er && er.message) || er)); return; }
    await supabase.from("rooms").update({ deleted_at: new Date().toISOString() }).eq("id", r.id);
    loadRooms(selClass);
  };

  const confirmDualDelete = async () => {
    setDualError("");
    const check = await verifyCredentials(dualCreds.username, dualCreds.password);
    if (!check.ok) { setDualError(check.error); return; }
    if (dualCreds.username === user.username) { setDualError("Le verificateur doit etre une personne differente"); return; }
    const supabase = getAuthedClient(token);
    const { data: verifierUser } = await supabase.from("users").select("role_nom, nom_complet").eq("username", dualCreds.username).maybeSingle();
    if (!verifierUser || verifierUser.role_nom !== "Administrateur") { setDualError("Seul un administrateur peut autoriser cette action"); return; }
    if (dualAction.type === "section" || dualAction.type === "classe") {
      try {
        const nb = await elevesPlaces(supabase, dualAction.type, dualAction.target.id);
        if (nb > 0) { setDualError(refusSuppression(dualAction.type, nb)); return; }
      } catch (er) { setDualError("Impossible de vérifier les élèves placés : " + ((er && er.message) || er)); return; }
    }

    if (dualAction.type === "section") {
      await supabase.from("sections").update({ deleted_at: new Date().toISOString() }).eq("id", dualAction.target.id);
      setDualAction(null); loadSections(year);
    } else if (dualAction.type === "classe") {
      await supabase.from("classes").update({ deleted_at: new Date().toISOString() }).eq("id", dualAction.target.id);
      setDualAction(null); loadClasses(selSection);
    } else if (dualAction.type === "suspend_fee") {
      const fee = dualAction.target;
      const newStatut = fee.statut === "actif" ? "suspendu" : "actif";
      await supabase.from("class_fees").update({ statut: newStatut, modified_by: dualCreds.username }).eq("id", fee.id);
      setDualAction(null); loadFees(selClass);
    }
  };

  const chargerPlanFrais = async (cls) => {
    if (!dFrais.creer || !year || !cls) { setPlanFrais(null); return; }
    setPlanFrais({ chargement: true });
    try {
      const supabase = getAuthedClient(token);
      setPlanFrais(await planFacturationClasse(supabase, { classUuid: cls.id, academicYearId: year.id }));
    } catch (e) { setPlanFrais({ erreur: (e && e.message) || "lecture impossible" }); }
  };
  const openFees = async (c, e) => { e.stopPropagation(); setFraisVoir(null); setModifFrais(null); setInfoFrais(""); setErreurFrais(""); setDesaccords({}); setShowFees(c); setResFact(null); setConfirmerFact(false); setPlanFrais(null); await loadFees(c); chargerPlanFrais(c); };
  const addFee = garderFrais(async () => {
    if (!dFrais.creer || !feeName) return;
    const supabase = getAuthedClient(token);
    const { error: e } = await supabase.from("class_fees").insert({
      nom: feeName, montant: Number(feeAmount) || 0, monnaie: feeCur, date_echeance: feeDate || null,
      class_uuid: showFees.id, statut: "actif", modified_by: user.username
    });
    if (!e) { setFeeName(""); setFeeAmount(""); setFeeDate(""); setResFact(null); await loadFees(showFees); chargerPlanFrais(showFees); }
  });
  // Crée les factures manquantes des élèves déjà placés. Le plan est relu juste avant : si les chiffres ont changé depuis l'affichage, on s'arrête et on redemande.
  const lancerFacturation = garderFact(async () => {
    if (!dFrais.creer || !showFees || !year) return;
    setResFact(null);
    try {
      const supabase = getAuthedClient(token);
      const frais = await planFacturationClasse(supabase, { classUuid: showFees.id, academicYearId: year.id });
      if (!planFrais || !planFrais.aFacturer || frais.nbFactures !== planFrais.nbFactures || frais.aFacturer.length !== planFrais.aFacturer.length) {
        setPlanFrais(frais); setConfirmerFact(false);
        setResFact({ info: "Les chiffres ont changé depuis l'affichage (" + frais.nbFactures + " facture(s) pour " + frais.aFacturer.length + " élève(s)). Vérifiez, puis confirmez de nouveau." });
        return;
      }
      setProgFact({ fait: 0, total: frais.aFacturer.length });
      const r = await facturerElevesManquants(supabase, { classUuid: showFees.id, academicYearId: year.id, eleves: frais.aFacturer, nomUtilisateur: user.username, userUuid: user.id, onProgress: (fait, total) => setProgFact({ fait, total }) });
      setResFact(r);
    } catch (e) { setResFact({ eleves: 0, factures: 0, erreurs: [(e && e.message) || "Erreur"] }); }
    setProgFact(null); setConfirmerFact(false);
    chargerPlanFrais(showFees);
  });
  const updateFeeDate = async (fee, date) => {
    if (!dFrais.modifier) return;
    const nouvelle = date || null;
    if (nouvelle === (fee.date_echeance || null)) return;   // le champ a seulement perdu le focus : rien n'a change
    const supabase = getAuthedClient(token);
    setInfoFrais(""); setErreurFrais("");
    const { error: e1 } = await supabase.from("class_fees").update({ date_echeance: nouvelle, modified_by: user.username }).eq("id", fee.id);
    if (e1) { setErreurFrais("L'échéance n'a pas été enregistrée (" + e1.message + ")."); loadFees(showFees); return; }
    // les factures deja emises prennent aussi la nouvelle echeance (avant, seul le frais changeait)
    const { error: e2 } = await supabase.from("client_factures").update({ date_echeance: nouvelle, modified_by: user.username }).eq("class_fee_uuid", fee.id).neq("statut", "annulee");
    if (e2) setErreurFrais("Échéance du frais enregistrée, mais pas celle des factures déjà émises (" + e2.message + "). Utilisez « Mettre en accord ».");
    loadFees(showFees);
  };

  const requestDelFee = (fee) => { if (!dFrais.annuler) return; setFeeAction({ fee, mode: "delete" }); setFeePassword(""); setFeeError(""); };
  const submitFeeAction = async () => {
    setFeeError("");
    if (!dFrais.annuler) { setFeeError("Tu n'as pas le droit de supprimer un frais."); return; }
    try {
      const check = await verifyCredentials(user.username, feePassword);
      if (!check.ok) { setFeeError(check.error); return; }
      const supabase = getAuthedClient(token);
      const nbPaiements = await compterPaiementsDuFrais(supabase, feeAction.fee.id);
      if (nbPaiements > 0) { setFeeAction({ ...feeAction, mode: "has_payments" }); return; }
      await supabase.from("class_fees").delete().eq("id", feeAction.fee.id);
      setFeeAction(null); loadFees(showFees);
    } catch (e) { setFeeError(e.message || "Erreur"); }
  };
  const requestSuspend = (fee) => { if (!dFrais.modifier && !accesFrais) return; setDualAction({ type: "suspend_fee", target: fee }); setDualCreds({ username: "", password: "" }); setDualError(""); };

  // Acces special (suppression de section/classe, suspension de frais) : mot de passe de la personne, action inscrite dans le rapport.
  const accesDual = dualAction ? (dualAction.type === "suspend_fee" ? accesFrais : accesStructure) : null;
  const tacheDual = dualAction && dualAction.type === "suspend_fee" ? "suspension_frais_classe" : "suppression_section_classe";
  const libelleDual = !dualAction ? "" : dualAction.type === "section" ? "Suppression de la section " + dualAction.target.nom
    : dualAction.type === "classe" ? "Suppression de la classe " + dualAction.target.nom
    : (dualAction.target.statut === "actif" ? "Suspension du frais " : "Réactivation du frais ") + dualAction.target.nom + ((showFees || selClass) ? " (classe " + (showFees || selClass).nom + ")" : "");
  const executerAvecAcces = async () => {
    const supabase = getAuthedClient(token);
    const a = dualAction, maintenant = new Date().toISOString();
    if (a.type === "section" || a.type === "classe") {
      const nb = await elevesPlaces(supabase, a.type, a.target.id);
      if (nb > 0) throw new Error(refusSuppression(a.type, nb));
    }
    if (a.type === "section") {
      const { error: e } = await supabase.from("sections").update({ deleted_at: maintenant }).eq("id", a.target.id);
      if (e) throw e;
      setDualAction(null); loadSections(year); return "Section supprimée";
    }
    if (a.type === "classe") {
      const { error: e } = await supabase.from("classes").update({ deleted_at: maintenant }).eq("id", a.target.id);
      if (e) throw e;
      setDualAction(null); loadClasses(selSection); return "Classe supprimée";
    }
    const nouveau = a.target.statut === "actif" ? "suspendu" : "actif";
    const { error: e } = await supabase.from("class_fees").update({ statut: nouveau, modified_by: user.username }).eq("id", a.target.id);
    if (e) throw e;
    setDualAction(null); if (showFees || selClass) loadFees(showFees || selClass); return nouveau === "suspendu" ? "Frais suspendu" : "Frais réactivé";
  };

  const fmt = (n) => Number(n || 0).toLocaleString();
  const texteTotal = (t) => Object.keys(t || {}).map((m) => fmt(t[m]) + " " + m).join(" + ") || "0 HTG";
  const pastille = (n) => (effectifs ? <span className={"badge " + (n > 0 ? "badge-blue" : "badge-gray")} style={{ fontSize: "13px" }} data-testid="effectif">{libelleEffectif(n)}</span> : null);
  let ligneEffectif = "";
  if (effectifs) {
    if (view === "sections") ligneEffectif = "Effectif de l'établissement : " + libelleEffectif(effectifs.total);
    else if (view === "classes" && selSection) ligneEffectif = "Section " + selSection.nom + " : " + libelleEffectif(effectifs.sections[selSection.id] || 0);
    else if (view === "rooms" && selClass) {
      const sans = effectifs.sansSalle[selClass.id] || 0;
      const aDesSalles = rooms.some((x) => !x.virtuelle);
      ligneEffectif = "Classe " + selClass.nom + " : " + libelleEffectif(effectifs.classes[selClass.id] || 0) + (aDesSalles && sans > 0 ? " (dont " + sans + " sans salle)" : "");
    }
  }
  const addLabel = view === "sections" ? "+ Nouvelle section" : view === "classes" ? "+ Nouvelle classe" : view === "rooms" ? "+ Nouvelle salle" : null;
  const modalTitle = view === "sections" ? "Nouvelle section" : view === "classes" ? "Nouvelle classe" : "Nouvelle salle";
  const nomPlaceholder = view === "sections" ? "Ex: Fondamentale" : view === "classes" ? "Ex: 7 AF" : "Ex: Salle A";

  if (!year) {
    return (
      <div className="page">
        <div className="page-header"><h1 className="page-title">Classes & Sections</h1></div>
        <div className="dash-placeholder"><p>Aucune annee academique active.</p></div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h1 className="page-title">Classes & Sections</h1>
          <p className="page-subtitle">Annee {year.nom}</p>
          {ligneEffectif && <p className="page-subtitle" style={{ fontWeight: 700, color: "var(--navy)" }} data-testid="effectif-vue">{ligneEffectif}</p>}
        </div>
        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
          {view === "sections" && dStructure.creer && <button className="btn-blue btn-sm" style={{ fontSize: "14px", padding: "11px 18px", borderRadius: "11px" }} onClick={() => setCopieOuverte(true)}>Copier la structure d'une autre année</button>}
          {addLabel && view !== "students" && dStructure.creer && <button className="btn-primary" onClick={openModal}>{addLabel}</button>}
        </div>
      </div>

      <div className="breadcrumb">
        <span className={"crumb" + (view === "sections" ? " active" : "")} onClick={backToSections}>Sections</span>
        {selSection && <><span className="crumb-sep">{">"}</span>
          <span className={"crumb" + (view === "classes" ? " active" : "")} onClick={backToClasses}>{selSection.nom}</span></>}
        {selClass && <><span className="crumb-sep">{">"}</span>
          <span className={"crumb" + (view === "rooms" ? " active" : "")} onClick={view === "students" ? backToRooms : undefined}>{selClass.nom}</span></>}
        {selRoom && <><span className="crumb-sep">{">"}</span>
          <span className="crumb active">{selRoom.nom}</span></>}
      </div>

      {error && !modalOpen && <div className="login-error" style={{ maxWidth: "500px", marginBottom: "16px" }}>{error}</div>}
      {infoSalle && view === "students" && <div style={{ background: "#e6f4ea", color: "#1e6b34", padding: "10px 14px", borderRadius: "8px", marginBottom: "14px" }}>{infoSalle}</div>}
      {loading && <p style={{ color: "var(--text-dim)" }}>Chargement...</p>}

      {!loading && (
        <div className="card-grid">
          {view === "sections" && sections.map((s) => (
            <div key={s.id} className="folder-card" onClick={() => openSection(s)}>
              {(dStructure.annuler || accesStructure) && <button className="folder-del" onClick={(e) => requestDelSection(s, e)}>x</button>}
              <div className="folder-icon folder-section">SEC</div>
              <div className="folder-name">{s.nom}</div>
              {pastille(effectifs ? (effectifs.sections[s.id] || 0) : 0)}
              {s.description && <div className="folder-desc">{s.description}</div>}
            </div>
          ))}
          {view === "sections" && sections.length === 0 && <div className="grid-empty">Aucune section pour {year.nom}. Ajoutez-en une.</div>}

          {view === "classes" && classes.map((c) => (
            <div key={c.id} className="folder-card" onClick={() => openClass(c)}>
              {(dStructure.annuler || accesStructure) && <button className="folder-del" onClick={(e) => requestDelClass(c, e)}>x</button>}
              <div className="folder-icon folder-class">CLS</div>
              <div className="folder-name">{c.nom}</div>
              {pastille(effectifs ? (effectifs.classes[c.id] || 0) : 0)}
              {c.description && <div className="folder-desc">{c.description}</div>}
              {dFrais.voir && <button className="folder-fees-btn" onClick={(e) => openFees(c, e)}>Gerer les frais</button>}
            </div>
          ))}
          {view === "classes" && classes.length === 0 && <div className="grid-empty">Aucune classe dans {selSection.nom}. Ajoutez-en une.</div>}

          {view === "rooms" && rooms.map((r) => (
            <div key={r.id} className="folder-card" onClick={() => openRoom(r)}>
              {!r.virtuelle && dStructure.annuler && <button className="folder-del" onClick={(e) => deleteRoom(r, e)}>x</button>}
              <div className="folder-icon folder-room">SAL</div>
              <div className="folder-name">{r.nom}</div>
              {pastille(effectifs ? (r.virtuelle ? (effectifs.sansSalle[selClass.id] || 0) : (effectifs.salles[r.id] || 0)) : 0)}
              {r.description && <div className="folder-desc">{r.description}</div>}
            </div>
          ))}
          {view === "rooms" && rooms.length === 0 && <div className="grid-empty">Aucune salle dans {selClass.nom}. Ajoutez-en une.</div>}

          {view === "students" && roomStudents.length > 0 && (
  <div style={{ gridColumn: "1 / -1", display: "flex", gap: "8px", alignItems: "center", marginBottom: "4px" }}>
    <span style={{ fontSize: "13px", color: "var(--text-soft)" }}>Affichage :</span>
    <button className={"btn-sm " + (modeEleves === "cartes" ? "btn-primary" : "btn-gray-cancel")} onClick={() => changerModeEleves("cartes")}>Cartes</button>
    <button className={"btn-sm " + (modeEleves === "liste" ? "btn-primary" : "btn-gray-cancel")} onClick={() => changerModeEleves("liste")}>Liste num&eacute;rot&eacute;e</button>
    <span style={{ marginLeft: "auto", fontSize: "13px", color: "var(--text-soft)" }}>{roomStudents.length} &eacute;l&egrave;ve(s)</span>
  </div>
)}
{view === "students" && modeEleves === "liste" && roomStudents.length > 0 && (
  <div className="table-card" style={{ gridColumn: "1 / -1" }}>
    <table className="data-table">
      <thead><tr><th style={{ width: "50px", textAlign: "center" }}>N&deg;</th><th>Photo</th><th>Matricule</th><th>Nom</th><th>Pr&eacute;nom</th><th>Sexe</th><th>Action</th></tr></thead>
      <tbody>
        {[...roomStudents].sort((a, b) => ((a.nom || "") + " " + (a.prenom || "")).localeCompare((b.nom || "") + " " + (b.prenom || ""), "fr", { sensitivity: "base" })).map((s, idx) => (
          <tr key={s.id} onClick={() => setProfileId(s.id)} style={{ cursor: "pointer" }}>
            <td style={{ textAlign: "center", fontWeight: 600 }}>{idx + 1}</td>
            <td>{s.photo ? <img src={s.photo} className="student-photo" alt="" /> : <div className="student-photo-empty">{((s.prenom || "")[0] || "") + ((s.nom || "")[0] || "")}</div>}</td>
            <td><strong>{s.matricule}</strong></td>
            <td>{s.nom}</td>
            <td>{s.prenom}</td>
            <td>{s.sexe || ""}</td>
            <td>{(dAssignation.annuler || accesRetrait) && <button className="btn-sm btn-red" onClick={(e) => demanderRetrait(s, e)}>Retirer de la salle</button>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
)}
{view === "students" && modeEleves === "cartes" && roomStudents.map((s) => (
            <div key={s.id} className="folder-card folder-student" onClick={() => setProfileId(s.id)} style={{ cursor: "pointer" }}>
              {s.photo
                ? <img src={s.photo} className="student-card-photo" alt="" />
                : <div className="student-card-photo-empty">{(s.prenom ? s.prenom[0] : "") + (s.nom ? s.nom[0] : "")}</div>}
              <div className="folder-name">{s.prenom} {s.nom}</div>
              <div className="folder-meta">{s.matricule}</div>
              {(dAssignation.annuler || accesRetrait) && <button className="btn-sm btn-red" style={{ marginTop: "6px" }} onClick={(e) => demanderRetrait(s, e)}>Retirer de la salle</button>}
            </div>
          ))}
          {view === "students" && roomStudents.length === 0 && <div className="grid-empty">Aucun eleve dans {selRoom.nom}. Assignez des eleves via le module Assignations.</div>}
        </div>
      )}

      {modalOpen && (
        <div className="modal-overlay" onClick={() => setModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header"><h3>{modalTitle}</h3><button className="modal-close" onClick={() => setModalOpen(false)}>x</button></div>
            {error && <div className="login-error" style={{ marginBottom: "14px" }}>{error}</div>}
            <div className="form-group" style={{ marginBottom: "16px" }}>
              <label>Nom *</label>
              <input value={mNom} onChange={(e) => setMNom(e.target.value)} placeholder={nomPlaceholder} autoFocus onKeyDown={(e) => e.key === "Enter" && submitModal()} />
            </div>
            <div className="form-group" style={{ marginBottom: "20px" }}>
              <label>Description (optionnel)</label>
              <input value={mDesc} onChange={(e) => setMDesc(e.target.value)} />
            </div>
            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
              <button className="btn-gray-cancel btn-sm" onClick={() => setModalOpen(false)}>Annuler</button>
              <button className="btn-primary" onClick={submitModal} disabled={saving}>{saving ? "Enregistrement..." : "Creer"}</button>
            </div>
          </div>
        </div>
      )}

      {showFees && (
        <div className="modal-overlay" onClick={() => { if (!fraisVoir && !modifFrais) setShowFees(null); }}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header"><h3>Frais - {showFees.nom}</h3><button className="modal-close" onClick={() => setShowFees(null)}>x</button></div>
            {dFrais.creer && (
            <div className="fee-add-row">
              <input placeholder="Nom du frais (ex: Ecolage)" value={feeName} onChange={(e) => setFeeName(e.target.value)} />
              <input type="number" placeholder="Montant" value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} />
              <input type="date" value={feeDate} onChange={(e) => setFeeDate(e.target.value)} title="Date d''echeance" style={{ maxWidth: "160px" }} />
              <select value={feeCur} onChange={(e) => setFeeCur(e.target.value)}>
                <option value="HTG">HTG</option><option value="USD">USD</option>
              </select>
              <button className="btn-primary" onClick={addFee} disabled={envoiFrais}>{envoiFrais ? "Ajout..." : "Ajouter"}</button>
            </div>
            )}
            {infoFrais && <p style={{ fontSize: "13px", color: "var(--ok)", margin: "10px 0 0" }} data-testid="fr-info">{infoFrais}</p>}
            {erreurFrais && <p style={{ fontSize: "13px", color: "var(--err)", margin: "10px 0 0" }} data-testid="fr-erreur">{erreurFrais}</p>}
            <table className="data-table" style={{ marginTop: "14px" }}>
              <thead><tr><th>Frais</th><th>Montant</th><th>Echeance</th><th></th></tr></thead>
              <tbody>
                {fees.length === 0 && <tr><td colSpan="4" className="table-empty">Aucun frais defini.</td></tr>}
                {fees.map((f) => (
                  <tr key={f.id} onClick={() => setFraisVoir(f)} style={{ cursor: "pointer" }} title="Voir les élèves et leurs transactions pour ce frais">
                    <td><strong>{f.nom}</strong><span className="wf-petit" style={{ color: "var(--accent)" }}>Voir les élèves ›</span>{dFrais.modifier && desaccords[f.id] > 0 && <span className="wf-etiquette" data-testid="fr-desaccord" title="Les factures déjà émises ne correspondent plus à ce frais">{desaccords[f.id] + " facture(s) à mettre en accord"}</span>}</td>
                    <td>{fmt(f.montant)} {f.monnaie}</td>
                    <td onClick={(e) => e.stopPropagation()}><input type="date" defaultValue={f.date_echeance || ""} disabled={!dFrais.modifier} onBlur={(e) => updateFeeDate(f, e.target.value)} style={{ padding: "6px", borderRadius: "6px", border: "1px solid var(--line)", fontSize: "12px" }} /></td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="table-actions">
                        {f.statut === "suspendu" ? <span className="badge badge-gray">Suspendu</span> : null}
                        {dFrais.modifier && desaccords[f.id] > 0 && <button className="btn-sm btn-gold" data-testid="fr-accord" onClick={(e) => { e.stopPropagation(); setModifFrais({ frais: f, miseEnAccord: true }); }}>Mettre en accord</button>}
                        {dFrais.modifier && <button className="btn-sm btn-blue" data-testid="fr-modifier" onClick={(e) => { e.stopPropagation(); setModifFrais({ frais: f, miseEnAccord: false }); }}>Modifier</button>}
                        {dFrais.annuler && <button className="btn-sm btn-red" onClick={(e) => { e.stopPropagation(); requestDelFee(f); }}>Suppr.</button>}
                        {(dFrais.modifier || accesFrais) && (f.statut === "actif"
                          ? <button className="btn-sm btn-gold" onClick={(e) => { e.stopPropagation(); requestSuspend(f); }}>Suspendre</button>
                          : <button className="btn-sm btn-green" onClick={(e) => { e.stopPropagation(); requestSuspend(f); }}>Reactiver</button>)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {dFrais.creer && planFrais && (
              <div style={{ marginTop: "16px" }}>
                {planFrais.chargement && <p style={{ fontSize: "13px", color: "var(--text-dim)" }}>Vérification des factures des élèves placés…</p>}
                {planFrais.erreur && <p style={{ fontSize: "13px", color: "var(--err)" }}>Vérification des factures impossible : {planFrais.erreur}</p>}
                {!planFrais.chargement && !planFrais.erreur && planFrais.frais.length > 0 && planFrais.aFacturer.length === 0 && planFrais.aVerifier.length === 0 && (
                  <p style={{ fontSize: "13px", color: "var(--ok)" }}>{planFrais.nbPlaces === 0 ? "Aucun élève n'est placé dans cette classe cette année." : "Les " + planFrais.nbPlaces + " élève(s) placé(s) dans cette classe sont facturés pour tous les frais actifs."}</p>
                )}
                {!planFrais.chargement && !planFrais.erreur && planFrais.aFacturer.length > 0 && (
                  <div style={{ background: "#fffbeb", border: "1px solid #fcd34d", borderRadius: "10px", padding: "14px" }}>
                    <p style={{ fontSize: "13px", color: "#92400e", margin: "0 0 10px" }}>
                      <strong>{planFrais.aFacturer.length} élève(s)</strong> déjà placé(s) dans cette classe ne sont pas facturés ({planFrais.nbFactures} facture(s), {texteTotal(planFrais.totalParMonnaie)} avant réductions).
                      Les frais ont été configurés après leur placement : tant que la facture n'existe pas, la Caisse n'affiche pas le frais et ne peut pas l'encaisser.
                    </p>
                    {!confirmerFact && !progFact && <button className="btn-primary" onClick={() => setConfirmerFact(true)}>Facturer les élèves déjà placés</button>}
                    {confirmerFact && !progFact && (
                      <div>
                        <p style={{ fontSize: "13px", margin: "0 0 10px" }}>Créer <strong>{planFrais.nbFactures} facture(s)</strong> pour <strong>{planFrais.aFacturer.length} élève(s)</strong>, total <strong>{texteTotal(planFrais.totalParMonnaie)}</strong> (réductions éventuelles appliquées) ? Les écritures comptables sont créées comme à l'assignation.</p>
                        <div style={{ display: "flex", gap: "10px" }}>
                          <button className="btn-gray-cancel btn-sm" onClick={() => setConfirmerFact(false)} disabled={envoiFact}>Annuler</button>
                          <button className="btn-primary" onClick={lancerFacturation} disabled={envoiFact}>{envoiFact ? "Facturation..." : "Oui, facturer"}</button>
                        </div>
                      </div>
                    )}
                    {progFact && <p style={{ fontSize: "13px", margin: 0 }}>Facturation en cours : {progFact.fait} / {progFact.total}…</p>}
                  </div>
                )}
                {!planFrais.chargement && !planFrais.erreur && planFrais.aVerifier.length > 0 && (
                  <p style={{ fontSize: "12px", color: "var(--text-dim)", marginTop: "10px" }}>{planFrais.aVerifier.length} élève(s) ont déjà des factures d'une autre classe cette année (changement de classe) : ils ne sont pas inclus, à décider avec l'administration.</p>
                )}
                {resFact && (
                  <div style={{ marginTop: "10px", fontSize: "13px" }}>
                    {resFact.info && <p style={{ color: "#92400e", margin: 0 }}>{resFact.info}</p>}
                    {resFact.factures !== undefined && !resFact.info && <p style={{ color: "var(--ok)", margin: 0 }}>Terminé : {resFact.factures} facture(s) créée(s) pour {resFact.eleves} élève(s).</p>}
                    {resFact.erreurs && resFact.erreurs.length > 0 && (
                      <div style={{ color: "var(--err)", marginTop: "6px" }}>
                        <strong>À vérifier ({resFact.erreurs.length}) :</strong>
                        <ul style={{ margin: "4px 0 0 18px" }}>{resFact.erreurs.slice(0, 8).map((m, i) => <li key={i}>{m}</li>)}</ul>
                        {resFact.erreurs.length > 8 && <div>… et {resFact.erreurs.length - 8} autre(s).</div>}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {modifFrais && showFees && year && (
        <ModifierFrais
          key={modifFrais.frais.id + (modifFrais.miseEnAccord ? "-accord" : "")}
          frais={modifFrais.frais} classe={showFees} annee={year} token={token} utilisateur={{ username: user.username, id: user.id }}
          miseEnAccord={modifFrais.miseEnAccord}
          verifierMotDePasse={(mdp) => verifyCredentials(user.username, mdp)}
          fermer={() => { setModifFrais(null); loadFees(showFees); chargerPlanFrais(showFees); }}
          termine={(res, modifs) => {
            setModifFrais(null); setErreurFrais(""); setResFact(null);
            setInfoFrais(res.factures > 0 ? "Frais enregistré : " + res.factures + " facture(s) mise(s) à jour, " + res.ecritures + " écriture(s) de correction au grand livre." : modifFrais.miseEnAccord ? "Les factures de ce frais sont déjà en accord." : "Frais enregistré.");
            loadFees(showFees); chargerPlanFrais(showFees);
          }}
        />
      )}

      {fraisVoir && showFees && fraisVoir.class_uuid === showFees.id && (
        <FraisEleves frais={fraisVoir} classe={showFees} annee={year} fermer={() => setFraisVoir(null)} />
      )}

      {copieOuverte && <CopierStructure onClose={() => setCopieOuverte(false)} onFait={() => loadSections(year)} />}
      {profileId && <StudentProfile studentId={profileId} onClose={() => setProfileId(null)} />}
      {retrait && (
        <RetraitAssignation
          cible={retrait} anneeId={year.id} anneeNom={year.nom}
          onClose={() => setRetrait(null)}
          onDone={(c, r) => {
            setRetrait(null);
            setInfoSalle(c.nom_complet + (r && r.dejaRetire ? " n'était déjà plus dans cette salle." : " a été retiré(e) de " + (c.salle_nom || c.classe_nom) + ". Il apparaît maintenant dans « À assigner » du module Assignations."));
            if (selRoom) loadRoomStudents(selRoom);
            majEffectifs(year);
          }}
        />
      )}

      {feeAction && (feeAction.mode === "delete" || feeAction.mode === "has_payments") && (
        <div className="modal-overlay" onClick={() => setFeeAction(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: "440px" }}>
            <div className="modal-header">
              <h3 style={{ color: "var(--err)" }}>{feeAction.mode === "has_payments" ? "Suppression impossible" : "Supprimer le frais"}</h3>
              <button className="modal-close" onClick={() => setFeeAction(null)}>x</button>
            </div>
            {feeAction.mode === "has_payments" ? (
              <div>
                <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: "10px", padding: "14px", marginBottom: "18px" }}>
                  <p style={{ fontSize: "13px", color: "#991b1b", margin: 0 }}>Le frais <strong>{feeAction.fee.nom}</strong> a des paiements enregistres. Il ne peut pas etre supprime.</p>
                  <p style={{ fontSize: "12px", color: "#b91c1c", margin: "8px 0 0" }}>Vous pouvez le <strong>suspendre</strong> a la place (il ne sera plus visible a la Caisse mais l''historique sera conserve).</p>
                </div>
                <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                  <button className="btn-gray-cancel btn-sm" onClick={() => setFeeAction(null)}>Fermer</button>
                  <button className="btn-sm btn-gold" onClick={() => { setFeeAction(null); requestSuspend(feeAction.fee); }}>Suspendre ce frais</button>
                </div>
              </div>
            ) : (
              <div>
                {feeError && <div className="login-error" style={{ marginBottom: "14px" }}>{feeError}</div>}
                <p style={{ fontSize: "13px", color: "var(--text-dim)", marginBottom: "14px" }}>Entrez votre mot de passe pour confirmer la suppression de <strong>{feeAction.fee.nom}</strong>.</p>
                <div className="form-group" style={{ marginBottom: "20px" }}>
                  <label>Votre mot de passe</label>
                  <input type="password" value={feePassword} onChange={(e) => setFeePassword(e.target.value)} autoFocus onKeyDown={(e) => e.key === "Enter" && submitFeeAction()} />
                </div>
                <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
                  <button className="btn-gray-cancel btn-sm" onClick={() => setFeeAction(null)}>Annuler</button>
                  <button className="btn-sm btn-red" onClick={submitFeeAction}>Supprimer</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {dualAction && accesDual && (
        <ConfirmationAccesSpecial tache={tacheDual} titre={libelleDual} resume={libelleDual} cible={libelleDual}
          detail={{ type: dualAction.type, id: dualAction.target.id }} onClose={() => setDualAction(null)} onAutorise={executerAvecAcces} />
      )}
      {dualAction && !accesDual && (
        <div className="modal-overlay" onClick={() => setDualAction(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: "420px" }}>
            <div className="modal-header">
              <h3 style={{ color: "var(--err)" }}>Autorisation requise</h3>
              <button className="modal-close" onClick={() => setDualAction(null)}>x</button>
            </div>
            <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: "10px", padding: "14px", marginBottom: "18px" }}>
              <p style={{ fontSize: "13px", color: "#991b1b", margin: 0 }}>
                <strong>Action sensible :</strong> {dualAction.type === "section" ? "Suppression de section" : dualAction.type === "classe" ? "Suppression de classe" : (dualAction.target.statut === "actif" ? "Suspendre le frais " + dualAction.target.nom : "Reactiver le frais " + dualAction.target.nom)}
              </p>
              <p style={{ fontSize: "12px", color: "#b91c1c", margin: "6px 0 0" }}>Un administrateur different doit confirmer cette action avec ses identifiants.</p>
            </div>
            {dualError && <div className="login-error" style={{ marginBottom: "14px" }}>{dualError}</div>}
            <div className="form-group" style={{ marginBottom: "14px" }}>
              <label>Identifiant de l''administrateur</label>
              <input value={dualCreds.username} onChange={(e) => setDualCreds({ ...dualCreds, username: e.target.value })} autoFocus />
            </div>
            <div className="form-group" style={{ marginBottom: "20px" }}>
              <label>Mot de passe</label>
              <input type="password" value={dualCreds.password} onChange={(e) => setDualCreds({ ...dualCreds, password: e.target.value })} onKeyDown={(e) => e.key === "Enter" && confirmDualDelete()} />
            </div>
            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
              <button className="btn-gray-cancel btn-sm" onClick={() => setDualAction(null)}>Annuler</button>
              <button className="btn-primary" onClick={confirmDualDelete}>Autoriser</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}