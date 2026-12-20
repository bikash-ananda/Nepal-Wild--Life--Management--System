# WLMS page-by-page API trace

Baseline: main branch. This is a static source trace, not a live authorization penetration test. It records direct calls from each routed page; shared child components and hooks still need a separate import-level pass.

## Routed pages and direct data flow

| Route | Page | Frontend calls / data | Backend handler |
|---|---|---|---|
| / | Home | Camera, Sensor, EdgeDevice, Device, DetectionEvent, Alert, Site, AIModel, TeamMember, WildlifeObservation, HwcCase | records.js |
| /national-wildlife | NationalWildlife | WildlifeObservation count/filter/aggregate; AnimalIndividual; DetectionEvent | records.js |
| /verification-game | VerificationGame | verificationGame review queue, player stats, answers | functions.js |
| /leaderboard | Leaderboard | verificationGame leaderboard and player stats | functions.js |
| /expert-review | ExpertReview | verificationGame reviewQueue, confirmLabel, overrideLabel | functions.js |
| /sites | Sites | Site list/create | records.js |
| /cameras | Cameras | Camera + Site list; camera status | records.js + cameras.js |
| /cameras/:id | CameraDetail | Camera get; camera connection, status, apply, RTMP credentials | records.js + cameras.js |
| /cameras/:id/live | CameraLive | Camera get; view token, events, event status/feed, PTZ, deterrence, control tunnel | records.js + cameras.js |
| /sensors | Sensors | Sensor + Site list/create | records.js |
| /detections | Detections | DetectionEvent list/update; previously attempted delete | records.js |
| /decision-engine | DecisionEngine | DeterrentRule + Site CRUD | records.js |
| /reports | Reports | DetectionEvent, Camera, Sensor lists | records.js |
| /map | MapView | Site, Camera, Sensor, DetectionEvent lists | records.js |
| /ai-response | AIResponseEngine | ResponseProtocol + Site CRUD | records.js |
| /predictions | Predictions | Prediction list | records.js |
| /deterrents | Deterrents | DeterrentDevice + Site CRUD | records.js |
| /automation | AutomationRules | AutomationRule + Site CRUD | records.js |
| /edge-devices | EdgeDevices | EdgeDevice list | records.js |
| /devices | DeviceManager | Device + Site CRUD, move and rename | records.js |
| /devices/:id | DeviceDetail | Device get | records.js |
| /device-dashboard | DeviceDashboard | Device list | records.js |
| /device-admin | DeviceAdmin | No direct API-client call in page source | inspect imported child components; possible UI-only page |
| /device-setup | DeviceSetupWizard | No direct API-client call in page source | inspect imported child components; possible UI-only page |
| /ai-verification | AIVerification | VerificationSample filters; verificationGame invoke | records.js + functions.js |
| /ai-models | AIModels | AI status; AIModel + Site; private upload; AI analyze | records.js + media.js + ai.js |
| /notifications | Notifications | Push config/status/subscribe/unsubscribe; NotificationContact/Rule/Site CRUD | notifications.js + records.js |
| /voice-bot | VoiceBot | VoiceCallLog list | records.js |
| /knowledge-base | KnowledgeBase | KnowledgeBase list/update/delete | records.js |
| /analytics | Analytics | WildlifeObservation distinct/filter/count/aggregate | records.js |
| /dataset-builder | DatasetBuilder | DatasetRecord list | records.js |
| /species-learning | SpeciesLearning | Species list/create; previously attempted delete | records.js |
| /ai-self-learning | AISelfLearning | DatasetRecord, TrainingJob, AIModel lists | records.js |
| /detection-reports | DetectionReports | DetectionEvent list; auth.me; upload; email | records.js + media.js + server integration |
| /site-comparison | SiteComparison | Site, DetectionEvent, Sensor, Camera lists | records.js |
| /detection-trends | DetectionTrends | DetectionEvent + Site lists | records.js |
| /team | Team | TeamMember list/update | records.js |
| /accounts | Accounts | User + Site list/create/update/disable | auth.js |
| /alert-subscribers | AlertSubscribers | Alert subscription admin list | alert-subscriptions.js |
| /whatsapp-agent | WhatsAppAgent | WhatsApp settings get/update | whatsapp-agent.js |
| /software-engineering | SoftwareEngineering | Engineering status/tasks/analyze/approve/reject/execute/security review | server.js dedicated handlers |
| /agent-operations | AgentOperations | Agent registry/tasks/create/execute | agents.js + server.js |
| /research-manager | ResearchManager | ResearchStudy CRUD | records.js |
| /team/add | AddTeamMember | file upload; TeamMember create | media.js + records.js |
| /team/:id | TeamMemberDetail | TeamMember get; DetectionEvent and Alert lists | records.js |
| /api-integrations | ApiIntegrations | informational API base display | no direct mutation |
| /incidents | Incidents | Incident + Site list/create; auth.me; private audio upload | records.js + media.js |
| /incidents/:id | IncidentDetail | Incident get/update | records.js |
| /hwc | Hwc | HwcCase + Site list/create; auth.me; private audio upload | records.js + media.js |
| /hwc/:id | HwcDetail | HwcCase get/update | records.js |
| /sightings | Sightings | WildlifeObservation list/create; auth.me | records.js |
| /patrols | Patrols | Patrol + Site list/create; auth.me | records.js |
| /patrols/:id | PatrolDetail | Patrol get/update | records.js |
| /individuals | Individuals | AnimalIndividual + Species filters | records.js |
| /individuals/:id | IndividualDetail | AnimalIndividual get; DetectionEvent and WildlifeObservation filters | records.js |
| /sighting-history | SightingHistory | AnimalIndividual, DetectionEvent, WildlifeObservation filters | records.js |
| /movement-map | MovementMap | AnimalIndividual, DetectionEvent, WildlifeObservation filters | records.js |
| /field-capture | FieldCapture | Site list; AI status; offline capture/sync path | records.js + functions.js + media.js |
| /public-capture | PublicCapture | direct fetch for public report polling; public upload/report; IndexedDB offline queue | functions.js + public.js + media.js |
| /login | Login | email/password login | auth.js |
| /register | Register | no direct API-client call found | registration flow needs confirmation |
| /forgot-password | ForgotPassword | password reset request | auth.js |
| /reset-password | ResetPassword | password reset submission | auth.js |
| public landing | PublicLanding | active notices, reverse geocode, public alert subscription | public.js + alert-subscriptions.js |
| research knowledge | ResearchKnowledge | public research list | research.js |
| species library | SpeciesLibrary | no direct API-client call found | inspect static/child-component data source |

## API client to backend registration

| API client family | Endpoint family | Backend registration | Primary persistence |
|---|---|---|---|
| Generic entity CRUD | /api/entities/:entity and /:id | registerRecordRoutes → records.js | app_records; User is special-cased |
| Authentication and accounts | /api/auth/* and /api/admin/users* | registerAuthRoutes → auth.js | app_users |
| Server functions | /api/functions/:name and public photo-report polling | registerFunctionRoutes → functions.js | app_records, AI jobs/reviews, media references |
| Media | /api/uploads, /api/public/uploads, /api/media/signed-url, /api/media/:id | registerMediaRoutes → media.js | media_assets + object bytes |
| Camera | /api/cameras/* | registerCameraRoutes → cameras.js | camera connection/credential tables + Camera/CameraEvent |
| AI | /api/ai/* | registerAiRoutes → ai.js | AI job/result state + inference service |
| Notifications | /api/notifications/* | registerNotificationRoutes → notifications.js | push subscriptions and notification delivery |
| Alert subscriptions | /api/public/alert-subscriptions and /api/admin/alert-subscriptions/* | registerAlertSubscriptionRoutes | dedicated subscription tables |
| WhatsApp | /api/admin/whatsapp-agent | registerWhatsAppAgentRoutes | dedicated settings/state |
| Research | /api/public/research | registerResearchRoutes | research records |
| Agents | /api/agents* and /api/admin/agent-tasks* | agents.js + server.js handlers | agent task/event tables |
| Engineering agent | /api/engineering/* | dedicated handlers in server.js | engineering task/audit records |
| Notices and email | /api/v1/notices/* and /api/integrations/send-email | dedicated handlers in server.js | public notices + provider integration |

## Confirmed frontend/backend mismatches

1. Backend generic deletion intentionally protects DetectionEvent and Species. Detections.jsx and SpeciesLearning.jsx previously exposed DELETE controls, so users would receive a conflict. The current PR changes these controls: detection events are no longer deletable from this page; species profiles are deactivated with active=false and retained.
2. Accounts.jsx calls User.delete(), but apiClient maps that call to PATCH status=disabled. It is disable-only, not physical deletion.
3. Navigation includes legacy/display roles not accepted by auth.js allowedRoles. Navigation visibility is not an authorization boundary.
4. DeviceAdmin, DeviceSetupWizard, SpeciesLibrary and Register have no direct API-client calls in their page source. Shared child components and hooks must be inspected before calling them UI-only.
5. Several dashboard/analytics pages request up to 500 records and aggregate in the browser. Confirm server-side caps, query plans and pagination before increasing event/observation volume.

## Remaining verification

- Trace imported child components and shared hooks for hidden API calls.
- Record exact payload keys, UI validation, backend validation, DB constraints and audit behavior for every write.
- Test unauthenticated, wrong-role, same-site, cross-site and owner/non-owner access for every dedicated endpoint.
- Verify public endpoint rate limits, upload size/type limits, consent and abuse controls.
- Keep strict field schemas additive and legacy-client compatible.
