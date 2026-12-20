import {
  LayoutDashboard, MapPin, Camera, Activity, Target, BookOpen,
  Zap, FileBarChart, Map, Shield, Brain, Workflow,
  Cpu, Settings, Phone, Globe, BarChart3, FileSpreadsheet, Scale,
  Users, Cable, Bell, Leaf, LineChart, ShieldAlert, Swords, Eye, Footprints, Fingerprint, History, Gamepad2, Trophy, ListOrdered, Route, BellRing, MessageCircle, Code2, Bot
} from "lucide-react";

const ALL_ROLES = ["super_admin", "researcher", "user"];
const ADMIN_ROLES = ["super_admin"];
const RESEARCH_ROLES = ["super_admin", "researcher"];
const TECH_ROLES = ["super_admin", "researcher", "user"];

export const navGroups = [
  {
    label: "Overview",
    items: [
      { label: "Dashboard", path: "/", icon: LayoutDashboard, roles: ALL_ROLES },
      { label: "Live Map", path: "/map", icon: Map, roles: ALL_ROLES },
      { label: "Analytics", path: "/analytics", icon: BarChart3, roles: ["super_admin", "researcher", "user"] },
      { label: "Detection Trends", path: "/detection-trends", icon: LineChart, roles: ALL_ROLES },
      { label: "Site Comparison", path: "/site-comparison", icon: Scale, roles: ["super_admin", "researcher", "user"] },
      { label: "Leaderboard", path: "/leaderboard", icon: Trophy, roles: ALL_ROLES },
    ],
  },
  {
    label: "Wildlife",
    items: [
      { label: "Detections", path: "/detections", icon: Target, roles: ALL_ROLES },
      { label: "Incidents", path: "/incidents", icon: ShieldAlert, roles: ALL_ROLES },
      { label: "HWC Cases", path: "/hwc", icon: Swords, roles: ALL_ROLES },
      { label: "Field Capture", path: "/field-capture", icon: Camera, roles: ALL_ROLES },
      { label: "Sightings", path: "/sightings", icon: Eye, roles: ALL_ROLES },
      { label: "Individuals", path: "/individuals", icon: Fingerprint, roles: ALL_ROLES },
      { label: "Sighting History", path: "/sighting-history", icon: History, roles: ALL_ROLES },
      { label: "Movement Map", path: "/movement-map", icon: Route, roles: ALL_ROLES },
      { label: "National Wildlife", path: "/national-wildlife", icon: Globe, roles: ALL_ROLES },
      { label: "Patrols", path: "/patrols", icon: Footprints, roles: ALL_ROLES },
      { label: "Alerts", path: "/notifications", icon: Bell, roles: ALL_ROLES },
      { label: "Predictions", path: "/predictions", icon: Brain, roles: ["super_admin", "researcher", "user"] },
      { label: "Decision Engine", path: "/decision-engine", icon: Zap, roles: ADMIN_ROLES },
      { label: "AI Response", path: "/ai-response", icon: Shield, roles: ["super_admin", "researcher", "user"] },
      { label: "Deterrents", path: "/deterrents", icon: Zap, roles: TECH_ROLES.concat(["user"]) },
      { label: "Automation", path: "/automation", icon: Workflow, roles: ADMIN_ROLES },
    ],
  },
  {
    label: "AI & Learning",
    items: [
      { label: "AI Verify", path: "/ai-verification", icon: Brain, roles: ["super_admin", "researcher", "user"] },
      { label: "Verification Game", path: "/verification-game", icon: Gamepad2, roles: ALL_ROLES },
      { label: "Expert Review", path: "/expert-review", icon: ListOrdered, roles: ADMIN_ROLES },
      { label: "Self-Learning", path: "/ai-self-learning", icon: Brain, roles: ADMIN_ROLES },
      { label: "AI Models", path: "/ai-models", icon: Cpu, roles: TECH_ROLES },
      { label: "Dataset Builder", path: "/dataset-builder", icon: Cpu, roles: ADMIN_ROLES },
      { label: "Species Learning", path: "/species-learning", icon: Cpu, roles: ADMIN_ROLES },
      { label: "Knowledge Base", path: "/knowledge-base", icon: Globe, roles: ["super_admin", "researcher", "user"] },
    ],
  },
  {
    label: "Farms & Devices",
    items: [
      { label: "Farms", path: "/sites", icon: Leaf, roles: ALL_ROLES },
      { label: "Cameras", path: "/cameras", icon: Camera, roles: TECH_ROLES.concat(["user"]) },
      { label: "Sensors", path: "/sensors", icon: Activity, roles: TECH_ROLES.concat(["user"]) },
      { label: "Devices", path: "/devices", icon: Cpu, roles: TECH_ROLES.concat(["user"]) },
      { label: "Device Dashboard", path: "/device-dashboard", icon: LayoutDashboard, roles: TECH_ROLES },
      { label: "Edge Devices", path: "/edge-devices", icon: Cpu, roles: TECH_ROLES },
      { label: "Device Admin", path: "/device-admin", icon: Settings, roles: ["super_admin"] },
      { label: "Device Setup", path: "/device-setup", icon: Settings, roles: ["super_admin"] },
    ],
  },
  {
    label: "Team & Administration",
    items: [
      { label: "Accounts & Site Access", path: "/accounts", icon: Users, roles: ["super_admin"] },
      { label: "Farmer Alert Registrations", path: "/alert-subscribers", icon: BellRing, roles: ["super_admin"] },
      { label: "WhatsApp AI Agent", path: "/whatsapp-agent", icon: MessageCircle, roles: ["super_admin"] },
      { label: "Software Engineering Agent", path: "/software-engineering", icon: Code2, roles: ["super_admin"] },
      { label: "Agent Operations", path: "/agent-operations", icon: Bot, roles: ["super_admin"] },
      { label: "Research Manager", path: "/research-manager", icon: BookOpen, roles: RESEARCH_ROLES },
      { label: "Team", path: "/team", icon: Users, roles: ALL_ROLES },
      { label: "API & Integrations", path: "/api-integrations", icon: Cable, roles: ADMIN_ROLES },
      { label: "Reports", path: "/reports", icon: FileBarChart, roles: ["super_admin", "researcher", "user"] },
      { label: "Detection Reports", path: "/detection-reports", icon: FileSpreadsheet, roles: ["super_admin", "researcher", "user"] },
      { label: "Voice Bot", path: "/voice-bot", icon: Phone, roles: ["super_admin", "researcher", "user"] },
    ],
  },
];

export const roleLabels = {
  super_admin: "Super Admin",
  researcher: "Researcher",
  user: "User",
};

export function canAccessNav(userRole, allowedRoles) {
  if (!userRole) return false;
  return allowedRoles.includes(userRole);
}

export function getFilteredNavGroups(userRole) {
  return navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => canAccessNav(userRole, item.roles)),
    }))
    .filter((group) => group.items.length > 0);
}

export const mobileNavItems = [
  { label: "Home", path: "/", icon: LayoutDashboard },
  { label: "Capture", path: "/field-capture", icon: Camera },
  { label: "Map", path: "/map", icon: Map },
  { label: "Alerts", path: "/notifications", icon: Bell },
  { label: "Team", path: "/team", icon: Users },
];
