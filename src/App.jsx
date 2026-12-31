import { Component, Suspense, lazy } from "react";
import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { LanguageProvider } from '@/lib/LanguageContext';
import ScrollToTop from './components/ScrollToTop';
import PwaUpdateNotice from '@/components/PwaUpdateNotice';
import PwaInstallPrompt, { isMyCameraPath } from '@/components/PwaInstallPrompt';
import Layout from '@/components/Layout';

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: "", componentStack: "" };
  }
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch(error, info) {
    console.error("WLMS page rendering failed", error, info);
    this.setState({
      errorMessage: String(error?.message || error || "Unknown rendering error"),
      componentStack: String(info?.componentStack || ""),
    });
  }
  render() {
    if (this.state.hasError) return (
      <main className="flex min-h-[70vh] items-center justify-center bg-slate-50 px-4 py-12">
        <section className="w-full max-w-2xl rounded-2xl border border-rose-200 bg-white p-6 shadow-sm" role="alert">
          <h1 className="text-xl font-semibold text-slate-900">This page could not be displayed</h1>
          <p className="mt-2 text-sm text-slate-600">A page component encountered an unexpected error. Your saved records have not been changed. Reload the page and try again.</p>
          <details className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-left">
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">Technical error details</summary>
            <p className="mt-3 break-words font-mono text-xs text-rose-800">{this.state.errorMessage || "The browser did not provide an error message."}</p>
            {this.state.componentStack && <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-600">{this.state.componentStack}</pre>}
          </details>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white">Reload page</button>
            <a href="/" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Go to dashboard</a>
          </div>
        </section>
      </main>
    );
    return this.props.children;
  }
}
const ResearchKnowledge = lazy(() => import('@/pages/ResearchKnowledge'));
const ResearchManager = lazy(() => import('@/pages/ResearchManager'));
const Home = lazy(() => import('@/pages/Home'));
const Sites = lazy(() => import('@/pages/Sites'));
const Cameras = lazy(() => import('@/pages/Cameras'));
const CameraDetail = lazy(() => import('@/pages/CameraDetail'));
const MyCamera = lazy(() => import('@/pages/MyCamera'));
const CameraLive = lazy(() => import('@/pages/CameraLive'));
const Sensors = lazy(() => import('@/pages/Sensors'));
const Detections = lazy(() => import('@/pages/Detections'));
const DecisionEngine = lazy(() => import('@/pages/DecisionEngine'));
const Reports = lazy(() => import('@/pages/Reports'));
const MapView = lazy(() => import('@/pages/MapView'));
const AIResponseEngine = lazy(() => import('@/pages/AIResponseEngine'));
const Predictions = lazy(() => import('@/pages/Predictions'));
const Deterrents = lazy(() => import('@/pages/Deterrents'));
const AutomationRules = lazy(() => import('@/pages/AutomationRules'));
const EdgeDevices = lazy(() => import('@/pages/EdgeDevices'));
const DeviceManager = lazy(() => import('@/pages/DeviceManager'));
const DeviceDetail = lazy(() => import('@/pages/DeviceDetail'));
const DeviceDashboard = lazy(() => import('@/pages/DeviceDashboard'));
const DeviceAdmin = lazy(() => import('@/pages/DeviceAdmin'));
const DeviceSetupWizard = lazy(() => import('@/pages/DeviceSetupWizard'));
const AIVerification = lazy(() => import('@/pages/AIVerification'));
const AIModels = lazy(() => import('@/pages/AIModels'));
const Notifications = lazy(() => import('@/pages/Notifications'));
const VoiceBot = lazy(() => import('@/pages/VoiceBot'));
const KnowledgeBase = lazy(() => import('@/pages/KnowledgeBase'));
const Analytics = lazy(() => import('@/pages/Analytics'));
const DatasetBuilder = lazy(() => import('@/pages/DatasetBuilder'));
const SpeciesLearning = lazy(() => import('@/pages/SpeciesLearning'));
const AISelfLearning = lazy(() => import('@/pages/AISelfLearning'));
const DetectionReports = lazy(() => import('@/pages/DetectionReports'));
const SiteComparison = lazy(() => import('@/pages/SiteComparison'));
const DetectionTrends = lazy(() => import('@/pages/DetectionTrends'));
const Team = lazy(() => import('@/pages/Team'));
const TeamMemberDetail = lazy(() => import('@/pages/TeamMemberDetail'));
const AddTeamMember = lazy(() => import('@/pages/AddTeamMember'));
const ApiIntegrations = lazy(() => import('@/pages/ApiIntegrations'));
const Incidents = lazy(() => import('@/pages/Incidents'));
const IncidentDetail = lazy(() => import('@/pages/IncidentDetail'));
const Hwc = lazy(() => import('@/pages/Hwc'));
const HwcDetail = lazy(() => import('@/pages/HwcDetail'));
const Sightings = lazy(() => import('@/pages/Sightings'));
const Patrols = lazy(() => import('@/pages/Patrols'));
const PatrolDetail = lazy(() => import('@/pages/PatrolDetail'));
const Individuals = lazy(() => import('@/pages/Individuals'));
const IndividualDetail = lazy(() => import('@/pages/IndividualDetail'));
const SightingHistory = lazy(() => import('@/pages/SightingHistory'));
const MovementMap = lazy(() => import('@/pages/MovementMap'));
const FieldCapture = lazy(() => import('@/pages/FieldCapture'));
const PublicCapture = lazy(() => import('@/pages/PublicCapture'));
const PublicLanding = lazy(() => import('@/pages/PublicLanding'));
const PublicWLMSCall = lazy(() => import('@/pages/PublicWLMSCall'));
const WLMSCallCenter = lazy(() => import('@/pages/WLMSCallCenter'));
const SpeciesLibrary = lazy(() => import('@/pages/SpeciesLibrary'));
const NationalWildlife = lazy(() => import('@/pages/NationalWildlife'));
const VerificationGame = lazy(() => import('@/pages/VerificationGame'));
const Leaderboard = lazy(() => import('@/pages/Leaderboard'));
const ExpertReview = lazy(() => import('@/pages/ExpertReview'));
const Login = lazy(() => import('@/pages/Login'));
const Register = lazy(() => import('@/pages/Register'));
const ForgotPassword = lazy(() => import('@/pages/ForgotPassword'));
const ResetPassword = lazy(() => import('@/pages/ResetPassword'));
const VerifyEmail = lazy(() => import('@/pages/VerifyEmail'));
const Accounts = lazy(() => import('@/pages/Accounts'));
const AlertSubscribers = lazy(() => import('@/pages/AlertSubscribers'));
const WhatsAppAgent = lazy(() => import('@/pages/WhatsAppAgent'));
const SoftwareEngineering = lazy(() => import('@/pages/SoftwareEngineering'));
const AgentOperations = lazy(() => import('@/pages/AgentOperations'));
// Add page imports here

const AuthenticatedApp = () => {
  const { isLoadingAuth, isAuthenticated, user } = useAuth();
  const location = useLocation();
  const isPublicRoute = location.pathname === "/public-capture";
  const isPublicCall = location.pathname === "/call-wlms";
  const isSpeciesLibrary = location.pathname === "/species-library";
  const isResearchKnowledge = location.pathname === "/research";

  const isPublicHome = ["/welcome", "/public"].includes(location.pathname) || (location.pathname === "/" && !isAuthenticated && !isLoadingAuth);
  const isAuthRoute = ["/login", "/register", "/forgot-password", "/reset-password", "/verify-email"].includes(location.pathname);

  if (isMyCameraPath(location.pathname)) return <MyCamera />;
  if (isPublicRoute) return <PublicCapture />;
  if (isPublicCall) return <PublicWLMSCall />;
  if (isSpeciesLibrary) return <SpeciesLibrary />;
  if (isResearchKnowledge) return <ResearchKnowledge />;
  if (isPublicHome) return <PublicLanding />;

  if (isAuthRoute) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
      </Routes>
    );
  }

  if (isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!isAuthenticated) {
    const returnTo = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={`/login?returnTo=${encodeURIComponent(returnTo)}`} replace />;
  }

  // A full page load, so the browser picks up the camera app's own manifest.
  if (user.role === "camera_owner") {
    window.location.replace("/my-camera");
    return null;
  }

  // Render the main app
  return (
    <Routes>
      {/* Keep legacy Super Admin bookmarks and login returnTo URLs working. */}
      <Route path="/admin" element={<Navigate to="/" replace />} />
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/national-wildlife" element={<NationalWildlife />} />
        <Route path="/verification-game" element={<VerificationGame />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/expert-review" element={<ExpertReview />} />
        <Route path="/sites" element={<Sites />} />
        <Route path="/cameras" element={<Cameras />} />
        <Route path="/cameras/:id" element={<CameraDetail />} />
        <Route path="/cameras/:id/live" element={<CameraLive />} />
        <Route path="/sensors" element={<Sensors />} />
        <Route path="/detections" element={<Detections />} />
        <Route path="/decision-engine" element={<DecisionEngine />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/map" element={<MapView />} />
        <Route path="/ai-response" element={<AIResponseEngine />} />
        <Route path="/predictions" element={<Predictions />} />
        <Route path="/deterrents" element={<Deterrents />} />
        <Route path="/automation" element={<AutomationRules />} />
        <Route path="/edge-devices" element={<EdgeDevices />} />
        <Route path="/devices" element={<DeviceManager />} />
        <Route path="/devices/:id" element={<DeviceDetail />} />
        <Route path="/device-dashboard" element={<DeviceDashboard />} />
        <Route path="/device-admin" element={<DeviceAdmin />} />
        <Route path="/device-setup" element={<DeviceSetupWizard />} />
        <Route path="/ai-verification" element={<AIVerification />} />
        <Route path="/ai-models" element={<AIModels />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/voice-bot" element={<VoiceBot />} />
        <Route path="/call-center" element={<WLMSCallCenter />} />
        <Route path="/knowledge-base" element={<KnowledgeBase />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/dataset-builder" element={<DatasetBuilder />} />
        <Route path="/species-learning" element={<SpeciesLearning />} />
        <Route path="/ai-self-learning" element={<AISelfLearning />} />
        <Route path="/detection-reports" element={<DetectionReports />} />
        <Route path="/site-comparison" element={<SiteComparison />} />
        <Route path="/detection-trends" element={<DetectionTrends />} />
        <Route path="/team" element={<Team />} />
        <Route path="/accounts" element={<Accounts />} />
        <Route path="/alert-subscribers" element={<AlertSubscribers />} />
        <Route path="/whatsapp-agent" element={<WhatsAppAgent />} />
        <Route path="/software-engineering" element={<SoftwareEngineering />} />
        <Route path="/agent-operations" element={<AgentOperations />} />
        <Route path="/research-manager" element={<ResearchManager />} />
        <Route path="/team/add" element={<AddTeamMember />} />
        <Route path="/team/:id" element={<TeamMemberDetail />} />
        <Route path="/api-integrations" element={<ApiIntegrations />} />
        <Route path="/incidents" element={<Incidents />} />
        <Route path="/incidents/:id" element={<IncidentDetail />} />
        <Route path="/hwc" element={<Hwc />} />
        <Route path="/hwc/:id" element={<HwcDetail />} />
        <Route path="/sightings" element={<Sightings />} />
        <Route path="/patrols" element={<Patrols />} />
        <Route path="/patrols/:id" element={<PatrolDetail />} />
        <Route path="/individuals" element={<Individuals />} />
        <Route path="/individuals/:id" element={<IndividualDetail />} />
        <Route path="/sighting-history" element={<SightingHistory />} />
        <Route path="/movement-map" element={<MovementMap />} />
        <Route path="/field-capture" element={<FieldCapture />} />
      </Route>
      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};


function RouteContent() {
  const location = useLocation();
  return (
    <AppErrorBoundary key={location.pathname}>
      <Suspense fallback={<div className="fixed inset-0 flex items-center justify-center" role="status" aria-label="Loading page"><div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-slate-800" /></div>}>
        <AuthenticatedApp />
      </Suspense>
    </AppErrorBoundary>
  );
}

function App() {

  return (
    <AuthProvider>
      <LanguageProvider>
        <QueryClientProvider client={queryClientInstance}>
          <Router>
            <ScrollToTop />
            <PwaUpdateNotice />
            <PwaInstallPrompt />
            <RouteContent />
          </Router>
          <Toaster />
        </QueryClientProvider>
      </LanguageProvider>
    </AuthProvider>
  )
}

export default App
