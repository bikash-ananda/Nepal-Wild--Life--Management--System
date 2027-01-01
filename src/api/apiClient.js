const API_ROOT = import.meta.env.VITE_API_BASE || "";

function endpoint(path) {
  return `${API_ROOT}${path}`;
}

async function request(path, options = {}) {
  const response = await fetch(endpoint(path), {
    credentials: "include",
    ...options,
    headers: {
      // Fastify rejects a JSON content type on a request with no body.
      ...(options.body === undefined || options.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
      ...options.headers,
    },
  });

  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json")
    ? await response.json()
    : null;

  if (!response.ok) {
    const error = new Error(
      payload?.error || `Request failed (${response.status})`
    );
    error.status = response.status;
    error.data = payload;
    throw error;
  }

  return payload;
}

function queryString(values = {}) {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(
      key,
      typeof value === "object" ? JSON.stringify(value) : String(value)
    );
  }

  const query = params.toString();
  return query ? `?${query}` : "";
}

function listOptions(sortOrOptions, limit) {
  if (typeof sortOrOptions === "string") {
    return { sort: sortOrOptions, limit };
  }

  if (typeof sortOrOptions === "number") {
    return { limit: sortOrOptions };
  }

  return {
    ...(sortOrOptions || {}),
    ...(limit ? { limit } : {}),
  };
}

function entityApi(entity) {
  const root = `/api/entities/${encodeURIComponent(entity)}`;

  return {
    list: (sortOrOptions, limit) =>
      request(`${root}${queryString(listOptions(sortOrOptions, limit))}`),

    filter: (filter = {}, sortOrOptions, limit) =>
      request(
        `${root}${queryString({
          filter,
          ...listOptions(sortOrOptions, limit),
        })}`
      ),

    count: async (filter = {}) => {
      const records = await request(`${root}${queryString({ filter, limit: 5000 })}`);
      return records.filter((record) => record?.is_demo !== true).length;
    },

    aggregate: async ({ query = {}, groupBy, dateBucket, sort, limit = 5000 } = {}) => {
      const records = await request(`${root}${queryString({ filter: query, limit: 5000 })}`);
      const researchRecords = records.filter((record) => record?.is_demo !== true);
      const buckets = new Map();
      const dateField = dateBucket?.field;
      const keyFor = (record) => {
        if (dateField) {
          const date = new Date(record?.[dateField]);
          if (Number.isNaN(date.getTime())) return null;
          const unit = dateBucket.unit;
          if (unit === "month") date.setDate(1);
          if (unit === "week") {
            const day = (date.getDay() + 6) % 7;
            date.setDate(date.getDate() - day);
          }
          date.setHours(0, 0, 0, 0);
          return date.toISOString();
        }
        return record?.[groupBy] ?? "Unknown";
      };
      for (const record of researchRecords) {
        const key = keyFor(record);
        if (key == null) continue;
        buckets.set(key, (buckets.get(key) || 0) + 1);
      }
      const rows = [...buckets].map(([key, count]) => ({ ...(dateField ? { [dateField]: key } : { [groupBy]: key }), count }));
      if (sort === "-count") rows.sort((a, b) => b.count - a.count);
      return { rows: rows.slice(0, limit) };
    },

    get: (id) => request(`${root}/${encodeURIComponent(id)}`),

    create: (payload) =>
      request(root, {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    update: (id, patch) =>
      request(`${root}/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),

    delete: (id) =>
      request(`${root}/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
  };
}

const entities = new Proxy(
  {},
  {
    get(_target, name) {
      if (typeof name !== "string") return undefined;

      if (name === "User") {
        return {
          list: () => request("/api/admin/users"),

          filter: (filter = {}) =>
            request("/api/admin/users").then((users) =>
              users.filter((user) =>
                Object.entries(filter).every(
                  ([key, value]) => user[key] === value
                )
              )
            ),

          get: (id) =>
            request(`/api/entities/User/${encodeURIComponent(id)}`),

          create: (payload) =>
            request("/api/admin/users", {
              method: "POST",
              body: JSON.stringify(payload),
            }),

          update: (id, patch) =>
            request(`/api/admin/users/${encodeURIComponent(id)}`, {
              method: "PATCH",
              body: JSON.stringify(patch),
            }),

          delete: (id) =>
            request(`/api/admin/users/${encodeURIComponent(id)}`, {
              method: "PATCH",
              body: JSON.stringify({ status: "disabled" }),
            }),
        };
      }

      return entityApi(name);
    },
  }
);

async function upload(path, { file, fields = {} }) {
  const form = new FormData();

  for (const [key, value] of Object.entries(fields)) {
    form.append(key, String(value));
  }

  form.append("file", file, file?.name || "capture.jpg");

  return request(path, {
    method: "POST",
    body: form,
  });
}

export const api = {
  entities,

  functions: {
    invoke: async (name, body = {}) => {
      const result = await request(
        `/api/functions/${encodeURIComponent(name)}`,
        {
          method: "POST",
          body: JSON.stringify(body),
        }
      );

      return result?.data && typeof result.data === "object"
        ? { ...result, ...result.data, data: result.data }
        : result;
    },
    fieldPhotoReport: (captureId) => request("/api/functions/fieldPhotoReport", {
      method: "POST",
      body: JSON.stringify({ capture_id: captureId }),
    }),
  },

  research: {
    publicList: (limit = 100) => request(`/api/public/research?limit=${encodeURIComponent(limit)}`),
  },

  locations: {
    metadata: () => request("/api/locations/metadata"),
    provinces: () => request("/api/locations/provinces"),
    districts: (provinceCode = "") => request(`/api/locations/districts?province_code=${encodeURIComponent(provinceCode)}`),
    localLevels: (districtCode = "") => request(`/api/locations/local-levels?district_code=${encodeURIComponent(districtCode)}`),
    wards: (municipalityCode) => request(`/api/locations/wards?municipality_code=${encodeURIComponent(municipalityCode)}`),
    resolve: (coordinates) => request("/api/locations/resolve", {
      method: "POST",
      body: JSON.stringify(coordinates),
    }),
    get: (id) => request(`/api/locations/${encodeURIComponent(id)}`),
    geometryStatus: () => request("/api/admin/locations/geometry-status"),
    validation: () => request("/api/admin/locations/validation"),
    importGeometryBatch: (payload) => request("/api/admin/locations/wards/geometry-batch", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  },

  alertSubscriptions: {
    create: (payload) => request("/api/public/alert-subscriptions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
    list: (limit = 50) => request(`/api/admin/alert-subscriptions?limit=${encodeURIComponent(limit)}`),
    previewMatch: (event) => request("/api/admin/alert-subscriptions/preview-match", {
      method: "POST",
      body: JSON.stringify(event),
    }),
  },

  agents: {
    registry: () => request("/api/agents"),
    tasks: (filters = {}) => request(`/api/admin/agent-tasks${queryString(filters)}`),
    createTask: (payload) => request("/api/admin/agent-tasks", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
    executeTask: (id) => request(`/api/admin/agent-tasks/${encodeURIComponent(id)}/execute`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
    retryTask: (id) => request(`/api/admin/agent-tasks/${encodeURIComponent(id)}/retry`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
    getTask: (id) => request(`/api/admin/agent-tasks/${encodeURIComponent(id)}`),
  },

  whatsappAgent: {
    get: () => request("/api/admin/whatsapp-agent"),
    update: (settings) => request("/api/admin/whatsapp-agent", {
      method: "PATCH",
      body: JSON.stringify(settings),
    }),
  },

  calls: {
    start: (language = "ne") => request("/api/public/calls", {
      method: "POST",
      body: JSON.stringify({ language }),
    }),
    requestStaff: (id, callerToken, topic) => request(`/api/public/calls/${encodeURIComponent(id)}/request-staff`, {
      method: "POST",
      body: JSON.stringify({ caller_token: callerToken, topic }),
    }),
    status: (id, callerToken) => request(`/api/public/calls/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: JSON.stringify({ caller_token: callerToken }),
    }),
    callerMediaTicket: (id, callerToken) => request(`/api/public/calls/${encodeURIComponent(id)}/media-ticket`, {
      method: "POST",
      body: JSON.stringify({ caller_token: callerToken }),
    }),
    end: (id, callerToken) => request(`/api/public/calls/${encodeURIComponent(id)}/end`, {
      method: "POST",
      body: JSON.stringify({ caller_token: callerToken }),
    }),
    queue: () => request("/api/admin/calls"),
    accept: (id) => request(`/api/admin/calls/${encodeURIComponent(id)}/accept`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
    operatorStatus: (id) => request(`/api/admin/calls/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
    operatorMediaTicket: (id) => request(`/api/admin/calls/${encodeURIComponent(id)}/media-ticket`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
    operatorEnd: (id) => request(`/api/admin/calls/${encodeURIComponent(id)}/end`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  },

  notifications: {
    pushConfig: () => request("/api/notifications/push-config"),

    pushStatus: () => request("/api/notifications/push-status"),

    subscribe: (subscription) =>
      request("/api/notifications/push-subscription", {
        method: "POST",
        body: JSON.stringify(subscription),
      }),

    unsubscribe: (endpoint) =>
      request("/api/notifications/push-subscription", {
        method: "DELETE",
        body: JSON.stringify({ endpoint }),
      }),
  },

  cameraOwners: {
    list: () => request("/api/admin/camera-owners"),
    create: (payload) => request("/api/admin/camera-owners", { method: "POST", body: JSON.stringify(payload) }),
    invite: (id) => request(`/api/admin/camera-owners/${encodeURIComponent(id)}/invite`, { method: "POST" }),
    assign: (cameraId, id) => request(`/api/cameras/${encodeURIComponent(cameraId)}/owners/${encodeURIComponent(id)}`, { method: "PUT" }),
    remove: (cameraId, id) => request(`/api/cameras/${encodeURIComponent(cameraId)}/owners/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },

  myCameraApp: {
    get: () => request("/api/my-camera-app"),
    rename: (name) => request("/api/admin/my-camera-app", { method: "PUT", body: JSON.stringify({ name }) }),
  },

  cameras: {
    snapshotUrl: (id, version) => endpoint(`/api/cameras/${encodeURIComponent(id)}/snapshot?v=${version}`),
    mine: () => request("/api/my-cameras"),
    stream: (id) => request(`/api/cameras/${encodeURIComponent(id)}/stream`),
    syncDoLynk: () => request("/api/cameras/dolynk/sync", { method: "POST" }),
    dolynkDevices: () => request("/api/cameras/dolynk/devices"),
    bindDoLynk: (payload) => request("/api/cameras/dolynk/bind", { method: "POST", body: JSON.stringify(payload) }),
    addDoLynk: (payload) => request("/api/cameras/dolynk", { method: "POST", body: JSON.stringify(payload) }),
    dolynk: (id) => request(`/api/cameras/${encodeURIComponent(id)}/dolynk`),
    talkUrl: (id) => `/api/cameras/${encodeURIComponent(id)}/talk`,
    dolynkPtz: (id, direction, action) => request(`/api/cameras/${encodeURIComponent(id)}/control/dolynk-ptz`, {
      method: "POST", body: JSON.stringify({ direction, action }),
    }),
    status: () =>
      request("/api/cameras/status").then(
        (response) => response.cameras || []
      ),

    testConnection: (payload) =>
      request("/api/cameras/test-connection", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    setup: (payload) =>
      request("/api/cameras/setup", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    getConnection: (id) =>
      request(`/api/cameras/${encodeURIComponent(id)}/connection`).then(
        (response) => response.connection
      ),

    // Generate one-time RTMP publishing credentials for a camera.
    rtmpCredentials: (id) =>
      request(
        `/api/cameras/${encodeURIComponent(id)}/rtmp-credentials`,
        { method: "POST", body: JSON.stringify({}) }
      ),

    configure: (id, payload) =>
      request(`/api/cameras/${encodeURIComponent(id)}/connection`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }).then((response) => response.connection),

    apply: (id) =>
      request(
        `/api/cameras/${encodeURIComponent(id)}/connection/apply`,
        { method: "POST" }
      ).then((response) => response.connection),

    remove: (id) =>
      request(`/api/cameras/${encodeURIComponent(id)}/connection`, {
        method: "DELETE",
      }),

    viewToken: (id) =>
      request(`/api/cameras/${encodeURIComponent(id)}/view-token`, {
        method: "POST",
      }),

    events: (id, limit = 30) =>
      request(
        `/api/cameras/${encodeURIComponent(id)}/events?limit=${encodeURIComponent(limit)}`
      ),

    eventStatus: (id) =>
      request(`/api/cameras/${encodeURIComponent(id)}/events/status`),

    eventFeedUrl: (id) =>
      `/api/cameras/${encodeURIComponent(id)}/events/ws`,

    ptz: (id, payload) =>
      request(`/api/cameras/${encodeURIComponent(id)}/control/ptz`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    deterrence: (id, payload) =>
      request(
        `/api/cameras/${encodeURIComponent(id)}/control/deterrence`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      ),

    // Connection merged with the P2P control profile, for the live-control panel only.
    getControlConnection: (id) =>
      request(`/api/cameras/${encodeURIComponent(id)}/connection`).then(
        (response) =>
          response.control
            ? { ...response.connection, ...response.control }
            : response.connection
      ),

    controlTunnel: {
      get: (id) =>
        request(`/api/cameras/${encodeURIComponent(id)}/control-tunnel`),
      save: (id, payload) =>
        request(`/api/cameras/${encodeURIComponent(id)}/control-tunnel`, {
          method: "PUT",
          body: JSON.stringify(payload),
        }),
      test: (id) =>
        request(`/api/cameras/${encodeURIComponent(id)}/control-tunnel/test`, {
          method: "POST",
        }),
      remove: (id) =>
        request(`/api/cameras/${encodeURIComponent(id)}/control-tunnel`, {
          method: "DELETE",
        }),
    },
  },

  engineering: {
    status: () => request("/api/engineering/status"),
    analyze: (requestText) => request("/api/engineering/analyze", { method: "POST", body: JSON.stringify({ request: requestText }) }),
    listTasks: () => request("/api/engineering/tasks").then((response) => response.tasks || []),
    createTask: (payload) => request("/api/engineering/tasks", { method: "POST", body: JSON.stringify(payload) }),
    approveTask: (id) => request("/api/engineering/tasks/" + encodeURIComponent(id) + "/approve", { method: "POST", body: JSON.stringify({}) }),
    executeTask: (id) => request("/api/engineering/tasks/" + encodeURIComponent(id) + "/execute", { method: "POST", body: JSON.stringify({}) }),
    securityReview: (id) => request("/api/engineering/tasks/" + encodeURIComponent(id) + "/security-review", { method: "POST", body: JSON.stringify({}) }),
    rejectTask: (id, note = "") => request("/api/engineering/tasks/" + encodeURIComponent(id) + "/reject", { method: "POST", body: JSON.stringify({ note }) }),
  },

  ai: {
    status: () => request("/api/ai/status"),

    analyze: (payload) =>
      request("/api/ai/analyze", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    // Transient viewfinder frames are analyzed without creating media or observation records.
    liveDetect: (frame) =>
      request("/api/ai/live-detect", {
        method: "POST",
        body: JSON.stringify({ frame }),
      }),
  },

  public: {
    activeNotices: (ward = "", municipality = "") =>
      request(
        `/api/v1/notices/active${queryString({ ward, municipality })}`
      ),

    submitDamageReport: (payload) =>
      request("/api/public/reports", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    reverseGeocode: (payload) =>
      request("/api/public/geocode/reverse", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    manageNotices: () => request("/api/v1/notices/manage"),

    createManualNotice: (payload) =>
      request("/api/v1/notices/manual", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    generateNoticeDraft: (payload) =>
      request("/api/v1/notices/ai-generate", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    publishNotice: (id) =>
      request(`/api/v1/notices/${encodeURIComponent(id)}/publish`, {
        method: "POST",
      }),
  },

  integrations: {
    Core: {
      UploadFile: ({ file }) => upload("/api/uploads", { file }),

      UploadPrivateFile: ({ file }) => upload("/api/uploads", { file }),

      UploadPublicFile: ({ file, consent }) => {
        if (consent !== true) throw new Error("Explicit public upload consent is required.");
        return upload("/api/public/uploads", { file, fields: { consent: true } });
      },

      CreateFileSignedUrl: ({ file_uri }) =>
        request("/api/media/signed-url", {
          method: "POST",
          body: JSON.stringify({ file_uri }),
        }),

      SendEmail: ({ to, subject, body }) =>
        request("/api/integrations/send-email", {
          method: "POST",
          body: JSON.stringify({ to, subject, body }),
        }),
    },
  },

  auth: {
    register: (payload) =>
      request("/api/auth/register", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    acceptInvite: (token, password) =>
      request("/api/auth/accept-invite", { method: "POST", body: JSON.stringify({ token, password }) }),

    me: () =>
      request("/api/auth/me").then((response) => response.user),

    loginViaEmailPassword: async (email, password) => {
      const response = await request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });

      return response.user;
    },

    logout: (redirectTo) => {
      const pending = request("/api/auth/logout", { method: "POST" }).catch(() => null);

      if (redirectTo) {
        pending.finally(() => {
          window.location.assign("/login");
        });
      }

      return pending;
    },

    redirectToLogin: (returnTo = window.location.href) => {
      const path = new URL(returnTo, window.location.origin);

      const relative =
        path.origin === window.location.origin
          ? `${path.pathname}${path.search}${path.hash}`
          : "/";

      window.location.assign(
        `/login?returnTo=${encodeURIComponent(relative)}`
      );
    },

    resetPasswordRequest: (email) =>
      request("/api/auth/request-password-reset", {
        method: "POST",
        body: JSON.stringify({ email }),
      }),

    resetPassword: (payload) =>
      request("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    verifyEmail: (token) =>
      request("/api/auth/verify-email", {
        method: "POST",
        body: JSON.stringify({ token }),
      }),

    resendVerification: (email) =>
      request("/api/auth/resend-verification", {
        method: "POST",
        body: JSON.stringify({ email }),
      }),

    loginWithProvider: () => {
      throw new Error(
        "External sign-in is not configured for this deployment."
      );
    },

    verifyOtp: (token) =>
      request("/api/auth/verify-email", {
        method: "POST",
        body: JSON.stringify({ token }),
      }),

    resendOtp: (email) =>
      request("/api/auth/resend-verification", {
        method: "POST",
        body: JSON.stringify({ email }),
      }),

    setToken: () => {},
  },
};

export default api;

