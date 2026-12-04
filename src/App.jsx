import React, { useEffect, useState } from "react";
import { useAuth } from "./AuthContext.jsx";
import Login from "./pages/Login.jsx";
import Layout, { IDS_PAGES } from "./components/Layout.jsx";
import { useDevice } from "./DeviceContext.jsx";
import { memoireRapideLocale } from "./memoireRapide.js";
import { pageDeLUrl, ecrirePageUrl, effacerPageUrl } from "./pageUrl.js";
import { useEspace } from "./espaceStore.js";
import { usePermissions } from "./PermissionsContext.jsx";
import { peutOuvrir } from "./permissionsCatalog.js";
import AccesRefuse from "./components/AccesRefuse.jsx";
import { signalerPage } from "./accesSpecial/accesSpecialStore.js";
import { pageLazy } from "./pageLazy.js";
import PageSuspense from "./PageSuspense.jsx";

// Chaque page est telechargee seulement quand on l'ouvre (voir pageLazy.js)
const Dashboard = pageLazy(() => import("./pages/Dashboard.jsx"));
const TableauBordAvance = pageLazy(() => import("./pages/TableauBordAvance.jsx"));
const Sales = pageLazy(() => import("./pages/Sales.jsx"));
const Students = pageLazy(() => import("./pages/Students.jsx"));
const Inscriptions = pageLazy(() => import("./pages/Inscriptions.jsx"));
const ExamensAdmission = pageLazy(() => import("./pages/ExamensAdmission.jsx"));
const DashboardPedagogie = pageLazy(() => import("./pages/DashboardPedagogie.jsx"));
const DisciplineDashboard = pageLazy(() => import("./pages/DisciplineDashboard.jsx"));
const DisciplineCarnets = pageLazy(() => import("./pages/DisciplineCarnets.jsx"));
const DisciplineSaisie = pageLazy(() => import("./pages/DisciplineSaisie.jsx"));
const DisciplineImprimables = pageLazy(() => import("./pages/DisciplineImprimables.jsx"));
const DisciplineConfig = pageLazy(() => import("./pages/DisciplineConfig.jsx"));
const DisciplineSuivi = pageLazy(() => import("./pages/DisciplineSuivi.jsx"));
const Classes = pageLazy(() => import("./pages/Classes.jsx"));
const Years = pageLazy(() => import("./pages/Years.jsx"));
const AnneesPassees = pageLazy(() => import("./pages/AnneesPassees.jsx"));
const Matieres = pageLazy(() => import("./pages/Matieres.jsx"));
const Notes = pageLazy(() => import("./pages/Notes.jsx"));
const SaisieNotes = pageLazy(() => import("./pages/SaisieNotes.jsx"));
const RegleAcademiques = pageLazy(() => import("./pages/RegleAcademiques.jsx"));
const DocumentsImprimables = pageLazy(() => import("./pages/DocumentsImprimables.jsx"));
const MoyennesIntervalle = pageLazy(() => import("./pages/MoyennesIntervalle.jsx"));
const SujetsExamens = pageLazy(() => import("./pages/SujetsExamens.jsx"));
const Reductions = pageLazy(() => import("./pages/Reductions.jsx"));
const JournalVersements = pageLazy(() => import("./pages/JournalVersements.jsx"));
const GrandeCaisse = pageLazy(() => import("./pages/GrandeCaisse.jsx"));
const PetiteCaisse = pageLazy(() => import("./pages/PetiteCaisse.jsx"));
const Users = pageLazy(() => import("./pages/Users.jsx"));
const Reports = pageLazy(() => import("./pages/Reports.jsx"));
const Store = pageLazy(() => import("./pages/Store.jsx"));
const StoreProfitability = pageLazy(() => import("./pages/StoreProfitability.jsx"));
const Purchasing = pageLazy(() => import("./pages/Purchasing.jsx"));
const Assignments = pageLazy(() => import("./pages/Assignments.jsx"));
const Programs = pageLazy(() => import("./pages/Programs.jsx"));
const MiscFees = pageLazy(() => import("./pages/MiscFees.jsx"));
const Settings = pageLazy(() => import("./pages/Settings.jsx"));
const InternalRequests = pageLazy(() => import("./pages/InternalRequests.jsx"));
const BSA = pageLazy(() => import("./pages/BSA.jsx"));
const Employees = pageLazy(() => import("./pages/Employees.jsx"));
const Devices = pageLazy(() => import("./pages/Devices.jsx"));
const Cashier = pageLazy(() => import("./pages/Cashier.jsx"));
const Delivery = pageLazy(() => import("./pages/Delivery.jsx"));
const ComptesBancaires = pageLazy(() => import("./pages/ComptesBancaires.jsx"));
const SousCaisses = pageLazy(() => import("./pages/SousCaisses.jsx"));
const PlanComptable = pageLazy(() => import("./pages/PlanComptable.jsx"));
const Ecritures = pageLazy(() => import("./pages/Ecritures.jsx"));
const RevenusDepenses = pageLazy(() => import("./pages/RevenusDepenses.jsx"));
const ComptesFournisseurs = pageLazy(() => import("./pages/ComptesFournisseurs.jsx"));
const ComptesClients = pageLazy(() => import("./pages/ComptesClients.jsx"));
const EtatsFinanciers = pageLazy(() => import("./pages/EtatsFinanciers.jsx"));
const RapprochementBancaire = pageLazy(() => import("./pages/RapprochementBancaire.jsx"));
const Immobilisations = pageLazy(() => import("./pages/Immobilisations.jsx"));
const ClotureCaisse = pageLazy(() => import("./pages/ClotureCaisse.jsx"));
const AccesSpeciaux = pageLazy(() => import("./pages/AccesSpeciaux.jsx"));

// Page a ouvrir pour chaque identifiant de menu : sert a precharger la page pendant que les droits se chargent
const PAGE_PAR_ID = {
  "dashboard_avance": TableauBordAvance,
  "disc_carnets": DisciplineCarnets,
  "disc_suivi": DisciplineSuivi,
  "disc_saisie": DisciplineSaisie,
  "disc_imprimables": DisciplineImprimables,
  "disc_config": DisciplineConfig,
  "inscriptions": Inscriptions,
  "examens_admission": ExamensAdmission,
  "annees_passees": AnneesPassees,
  "matieres": Matieres,
  "notes": Notes,
  "saisie-notes": SaisieNotes,
  "regles-academiques": RegleAcademiques,
  "documents-imprimables": DocumentsImprimables,
  "moyennes-intervalle": MoyennesIntervalle,
  "sujets_examens": SujetsExamens,
  "students": Students,
  "assignments": Assignments,
  "programs": Programs,
  "misc_fees": MiscFees,
  "settings": Settings,
  "internal_requests": InternalRequests,
  "bsa": BSA,
  "employees": Employees,
  "devices": Devices,
  "cashier": Cashier,
  "delivery": Delivery,
  "comptes_bancaires": ComptesBancaires,
  "sous_caisses": SousCaisses,
  "plan_comptable": PlanComptable,
  "ecritures": Ecritures,
  "accounting": RevenusDepenses,
  "cloture_caisse": ClotureCaisse,
  "classes": Classes,
  "years": Years,
  "reductions": Reductions,
  "journal": JournalVersements,
  "expenses_grande": GrandeCaisse,
  "expenses_petite": PetiteCaisse,
  "users": Users,
  "acces_speciaux": AccesSpeciaux,
  "reports": Reports,
  "store": Store,
  "store_profitability": StoreProfitability,
  "purchasing": Purchasing,
  "fournisseurs": ComptesFournisseurs,
  "clients": ComptesClients,
  "etats_financiers": EtatsFinanciers,
  "rapprochement": RapprochementBancaire,
  "immobilisations": Immobilisations,
  "sales": Sales,
};
function composantDe(page, espace) {
  if (page === "dashboard") return espace === "discipline" ? DisciplineDashboard : espace === "pedagogie" ? DashboardPedagogie : Dashboard;
  return PAGE_PAR_ID[page];
}

export default function App() {
  const { user, loading } = useAuth();
  // Appareil avec "Memoire rapide" (accorde par l'administrateur dans Appareils) : apres F5 on rouvre le module qui etait ouvert, memorise dans l'adresse.
  // Les autres appareils reviennent au tableau de bord comme avant.
  const [page, setPage] = useState(() => (memoireRapideLocale() && pageDeLUrl(IDS_PAGES)) || "dashboard");
  const appareil = useDevice();
  const memoireRapide = !!(appareil && appareil.memoireRapide);
  const { espace } = useEspace();
  const permissions = usePermissions();
  const droitsSig = permissions ? permissions.droitsSig : "";
  // Acces special a droits temporaires : chaque page ouverte grace a ces droits entre dans le rapport (accesSpecial/accesSpecialStore.js)
  useEffect(() => { signalerPage(page, espace); }, [page, espace, droitsSig]);
  // La page demandee commence a se telecharger tout de suite, en meme temps que les droits (au lieu d'attendre qu'ils soient lus)
  useEffect(() => {
    const C = composantDe(page, espace);
    if (C && C.precharger) { try { C.precharger().catch(() => {}); } catch (e) { /* ignore */ } }
  }, [page, espace]);
  // L'adresse suit le module ouvert (#/espace/page), seulement avec "Memoire rapide". Sans ce privilege, ou session fermee (deconnexion, inactivite) : adresse effacee
  useEffect(() => {
    if (loading) return;
    if (!user) { setPage("dashboard"); effacerPageUrl(); return; }
    if (!memoireRapide) { effacerPageUrl(); return; }
    ecrirePageUrl(espace, page);
  }, [loading, user, memoireRapide, page, espace]);

  if (loading) return null;
  if (!user) return <Login />;

  // Une page ne s'affiche que si le role a le droit "voir" : cacher l'entree du menu ne suffit pas
  const pret = !!(permissions && permissions.loaded);
  const autorise = pret && peutOuvrir(permissions.can, page, espace);
  const pageAffichee = autorise ? page : null;

  return (
    <Layout current={page} onNavigate={setPage}>
      <PageSuspense cle={pageAffichee}>
      {pageAffichee === "dashboard" && (espace === "discipline" ? <DisciplineDashboard onNavigate={setPage} /> : espace === "pedagogie" ? <DashboardPedagogie onNavigate={setPage} /> : <Dashboard />)}
      {pageAffichee === "dashboard_avance" && <TableauBordAvance onNavigate={setPage} />}
      {pageAffichee === "disc_carnets" && <DisciplineCarnets />}
      {pageAffichee === "disc_suivi" && <DisciplineSuivi />}
      {pageAffichee === "disc_saisie" && <DisciplineSaisie />}
      {pageAffichee === "disc_imprimables" && <DisciplineImprimables />}
      {pageAffichee === "disc_config" && <DisciplineConfig />}
      {pageAffichee === "inscriptions" && <Inscriptions />}
      {pageAffichee === "examens_admission" && <ExamensAdmission />}
      {pageAffichee === "annees_passees" && <AnneesPassees />}
      {pageAffichee === "matieres" && <Matieres />}
      {pageAffichee === "notes" && <Notes />}
      {pageAffichee === "saisie-notes" && <SaisieNotes />}
      {pageAffichee === "regles-academiques" && <RegleAcademiques />}
      {pageAffichee === "documents-imprimables" && <DocumentsImprimables />}
      {pageAffichee === "moyennes-intervalle" && <MoyennesIntervalle />}
      {pageAffichee === "sujets_examens" && <SujetsExamens />}
      {pageAffichee === "students" && <Students />}
      {pageAffichee === "assignments" && <Assignments />}
      {pageAffichee === "programs" && <Programs />}
      {pageAffichee === "misc_fees" && <MiscFees />}
      {pageAffichee === "settings" && <Settings />}
      {pageAffichee === "internal_requests" && <InternalRequests />}
      {pageAffichee === "bsa" && <BSA />}
      {pageAffichee === "employees" && <Employees />}
      {pageAffichee === "devices" && <Devices />}
      {pageAffichee === "cashier" && <Cashier />}
      {pageAffichee === "delivery" && <Delivery />}
      {pageAffichee === "comptes_bancaires" && <ComptesBancaires />}
      {pageAffichee === "sous_caisses" && <SousCaisses />}
      {pageAffichee === "plan_comptable" && <PlanComptable />}
      {pageAffichee === "ecritures" && <Ecritures />}
      {pageAffichee === "accounting" && <RevenusDepenses />}
      {pageAffichee === "cloture_caisse" && <ClotureCaisse />}
      {pageAffichee === "classes" && <Classes />}
      {pageAffichee === "years" && <Years />}
      {pageAffichee === "reductions" && <Reductions />}
      {pageAffichee === "journal" && <JournalVersements />}
      {pageAffichee === "expenses_grande" && <GrandeCaisse />}
      {pageAffichee === "expenses_petite" && <PetiteCaisse />}
      {pageAffichee === "users" && <Users />}
      {pageAffichee === "acces_speciaux" && <AccesSpeciaux />}
      {pageAffichee === "reports" && <Reports />}
      {pageAffichee === "store" && <Store />}
      {pageAffichee === "store_profitability" && <StoreProfitability />}
      {pageAffichee === "purchasing" && <Purchasing />}
      {pageAffichee === "fournisseurs" && <ComptesFournisseurs />}
      {pageAffichee === "clients" && <ComptesClients />}
      {pageAffichee === "etats_financiers" && <EtatsFinanciers />}
      {pageAffichee === "rapprochement" && <RapprochementBancaire />}
      {pageAffichee === "immobilisations" && <Immobilisations />}
      {pageAffichee === "sales" && <Sales />}
      </PageSuspense>
      {pret && !autorise && <AccesRefuse accueil={"dashboard" === page} />}
    </Layout>
  );
}