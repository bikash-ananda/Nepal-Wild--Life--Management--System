import {
  LayoutDashboard, Camera, Activity, Target, BookOpen, Zap, FileBarChart,
  Map, Shield, Brain, Workflow, Cpu, Settings, Phone, Globe, BarChart3,
  FileSpreadsheet, Scale, Users, Cable, Bell, Leaf, LineChart, ShieldAlert,
  Swords, Eye, Footprints, Fingerprint, History, Gamepad2, Trophy,
  ListOrdered, Route, BellRing, MessageCircle, Code2, Bot
} from "lucide-react";

const ADMIN = ["super_admin"];
const RESEARCH = ["super_admin", "researcher"];
const DEVICE = ["super_admin", "researcher", "user"];

export const navGroups = [
  {
    label: "Overview",
    items: [
      { label: "Dashboard", path: "/", icon: LayoutDashboard, roles: DEVICE },
      { label: "Live Map", path: "/map", icon: Map, roles: DEVICE },
      { label: "Analytics", path: "/analytics", icon: BarChart3, roles: RESEARCH },
      { label: "Detection Trends", path: "/detection-trends", icon: LineChart, roles: RESEARCH },
      { label: "Site Comparison", path: "/site-comparison", icon: Scale, roles: RESEARCH },
      { label: "Leaderboard", path: "/leaderboard", icon: Trophy, roles: DEVICE },
    ],
  },
  {
    label: "Wildlife",
    items: [
      { label: "Detections", path: "/detections", icon: Target, roles: DEVICE },
      { label: "Incidents", path: "/incidents", icon: ShieldAlert, roles: DEVICE },
      { label: "HWC Cases", path: "/hwc", icon: Swords, roles: DEVICE },
      { label: "Field Capture", path: "/field-capture", icon: Camera, roles: DEVICE },
      { label: "Sightings", path: "/sightings", icon: Eye, roles: DEVICE },
      { label: "Individuals", path: "/individuals", icon: Fingerprint, roles: RESEARCH },
      { label: "Sighting History", path: "/sighting-history", icon: History, roles: RESEARCH },
      { label: "Movement Map", path: "/movement-map", icon: Route, roles: RESEARCH },
      { label: "National Wildlife", path: "/national-wildlife", icon: Globe, roles: DEVICE },
      { label: "Patrols", path: "/patrols", icon: Footprints, roles: RESEARCH },
      { label: "Alerts", path: "/notifications", icon: Bell, roles: DEVICE },
      { label: "Predictions", path: "/predictions", icon: Brain, roles: RESEARCH },
      { label: "Decision Engine", path: "/decision-engine", icon: Zap, roles: RESEARCH },
      { label: "AI Response", path: "/ai-response", icon: Shield, roles: RESEARCH },
      { label: "Deterrents", path: "/deterrents", icon: Zap, roles: RESEARCH },
      { label: "Automation", path: "/automation", icon: Workflow, roles: ADMIN },
    ],
  },
  {
    label: "AI & Learning",
    items: [
      { label: "AI Verify", path: "/ai-verification", icon: Brain, roles: RESEARCH },
      { label: "Verification Game", path: "/verification-game", icon: Gamepad2, roles: DEVICE },
      { label: "Expert Review", path: "/expert-review", icon: ListOrdered, roles: RESEARCH },
      { label: "Self-Learning", path: "/ai-self-learning", icon: Brain, roles: ADMIN },
      { label: "AI Models", path: "/ai-models", icon: Cpu, roles: RESEARCH },
      { label: "Dataset Builder", path: "/dataset-builder", icon: Cpu, roles: RESEARCH },
      { label: "Species Learning", path: "/species-learning", icon: Cpu, roles: RESEARCH },
      { label: "Knowledge Base", path: "/knowledge-base", icon: Globe, roles: DEVICE },
    ],
  },
  {
    label: "Farms & Devices",
    items: [
      { label: "Farms", path: "/sites", icon: Leaf, roles: DEVICE },
      { label: "Cameras", path: "/cameras", icon: Camera, roles: DEVICE },
      { label: "Sensors", path: "/sensors", icon: Activity, roles: DEVICE },
      { label: "Devices", path: "/devices", icon: Cpu, roles: RESEARCH },
      { label: "Device Dashboard", path: "/device-dashboard", icon: LayoutDashboard, roles: DEVICE },
      { label: "Edge Devices", path: "/edge-devices", icon: Cpu, roles: ADMIN },
      { label: "Device Admin", path: "/device-admin", icon: Settings, roles: ADMIN },
      { label: "Device Setup", path: "/device-setup", icon: Settings, roles: ADMIN },
    ],
  },
  {
    label: "Team & Administration",
    items: [
      { label: "Accounts & Site Access", path: "/accounts", icon: Users, roles: ADMIN },
      { label: "Farmer Alert Registrations", path: "/alert-subscribers", icon: BellRing, roles: ADMIN },
      { label: "WhatsApp AI Agent", path: "/whatsapp-agent", icon: MessageCircle, roles: ADMIN },
      { label: "Software Engineering Agent", path: "/software-engineering", icon: Code2, roles: ADMIN },
      { label: "Agent Operations", path: "/agent-operations", icon: Bot, roles: ADMIN },
      { label: "WLMS Call Center", path: "/call-center", icon: Phone, roles: ADMIN },
      { label: "Research Manager", path: "/research-manager", icon: BookOpen, roles: RESEARCH },
      { label: "Team", path: "/team", icon: Users, roles: RESEARCH },
      { label: "API & Integrations", path: "/api-integrations", icon: Cable, roles: ADMIN },
      { label: "Reports", path: "/reports", icon: FileBarChart, roles: DEVICE },
      { label: "Detection Reports", path: "/detection-reports", icon: FileSpreadsheet, roles: DEVICE },
      { label: "Voice Bot", path: "/voice-bot", icon: Phone, roles: DEVICE },
    ],
  },
];

export const roleLabels = {
  super_admin: "Super Admin",
  researcher: "Researcher",
  user: "User",
};

export function canAccessNav(userRole, allowedRoles) {
  return Boolean(userRole) && allowedRoles.includes(userRole);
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
  { label: "Farms", path: "/sites", icon: Leaf },
  { label: "Alerts", path: "/notifications", icon: Bell },
  { label: "Devices", path: "/device-dashboard", icon: Cpu },
];
