const state = {
  config: null,
  session: null,
  draft: null
};

const elements = {
  authView: document.getElementById("auth-view"),
  appView: document.getElementById("app-view"),
  toast: document.getElementById("toast"),
  telegramLoginBtn: document.getElementById("telegram-login-btn"),
  memberName: document.getElementById("member-name"),
  memberUsername: document.getElementById("member-username"),
  logoutBtn: document.getElementById("logout-btn"),
  overlayLogoutBtn: document.getElementById("overlay-logout-btn"),
  joinGroupBtn: document.getElementById("join-group-btn"),
  refreshStatusBtn: document.getElementById("refresh-status-btn"),
  membershipOverlay: document.getElementById("membership-overlay"),
  overlayTitle: document.getElementById("overlay-title"),
  overlayCopy: document.getElementById("overlay-copy"),
  composeState: document.getElementById("compose-state"),
  readyState: document.getElementById("ready-state"),
  mailForm: document.getElementById("mail-form"),
  generateDraftBtn: document.getElementById("generate-draft-btn"),
  openEmailBtn: document.getElementById("open-email-btn"),
  copyContentBtn: document.getElementById("copy-content-btn"),
  nextEmailBtn: document.getElementById("next-email-btn"),
  readySummary: document.getElementById("ready-summary"),
  recipientChip: document.getElementById("recipient-chip"),
  composeInputs: Array.from(document.querySelectorAll("#mail-form input"))
};

init();

async function init() {
  wireEvents();
  await loadConfig();
  await loadSession();
  showUrlMessages();
}

function wireEvents() {
  elements.telegramLoginBtn.addEventListener("click", () => {
    window.location.href = "/auth/telegram";
  });

  elements.logoutBtn.addEventListener("click", logout);
  elements.overlayLogoutBtn.addEventListener("click", logout);
  elements.refreshStatusBtn.addEventListener("click", refreshStatus);
  elements.mailForm.addEventListener("submit", prepareDraft);
  elements.openEmailBtn.addEventListener("click", openEmailClient);
  elements.copyContentBtn.addEventListener("click", copyTemplate);
  elements.nextEmailBtn.addEventListener("click", resetComposer);
}

async function loadConfig() {
  const response = await fetch("/api/config");
  state.config = await response.json();

  elements.joinGroupBtn.href = state.config.groupUrl;
  elements.recipientChip.textContent = `To: ${state.config.hdfcEmail}`;

  if (!state.config.telegramLoginEnabled) {
    elements.telegramLoginBtn.disabled = true;
    elements.telegramLoginBtn.textContent = "Telegram login not configured";
    showToast(
      "Configure TELEGRAM_CLIENT_ID and TELEGRAM_CLIENT_SECRET in .env before using live Telegram login.",
      false
    );
  }
}

async function loadSession() {
  const response = await fetch("/api/session");
  state.session = await response.json();
  renderSession();
}

function renderSession() {
  const authenticated = Boolean(state.session?.authenticated);
  const access = state.session?.access;
  const user = state.session?.user;

  if (!authenticated) {
    elements.authView.classList.remove("hidden");
    elements.appView.classList.add("hidden");
    resetComposer();
    setFormEnabled(false);
    return;
  }

  elements.authView.classList.add("hidden");
  elements.appView.classList.remove("hidden");
  elements.memberName.textContent = user.fullName || user.firstName || "Telegram User";
  elements.memberUsername.textContent = user.username
    ? `@${user.username}`
    : "Telegram account connected";

  if (!access.telegramCheckEnabled) {
    showOverlay(
      "Telegram setup is incomplete.",
      "The login worked, but the bot cannot verify membership until the server configuration is fixed."
    );
    setFormEnabled(false);
    renderDraftState();
    return;
  }

  if (access.isMember) {
    hideOverlay();
    setFormEnabled(true);
    renderDraftState();
    return;
  }

  showOverlay(
    "Join the Telegram channel to unlock this tool.",
    access.telegramCheckError ||
      "Use the same Telegram account, join the channel, then tap I've Joined."
  );
  setFormEnabled(false);
  renderDraftState();
}

function showOverlay(title, copy) {
  elements.overlayTitle.textContent = title;
  elements.overlayCopy.textContent = copy;
  elements.membershipOverlay.classList.remove("hidden");
}

function hideOverlay() {
  elements.membershipOverlay.classList.add("hidden");
}

function setFormEnabled(enabled) {
  for (const input of elements.composeInputs) {
    input.disabled = !enabled;
  }

  elements.generateDraftBtn.disabled = !enabled;
  elements.openEmailBtn.disabled = !enabled;
  elements.copyContentBtn.disabled = !enabled;
  elements.nextEmailBtn.disabled = !enabled;
}

async function refreshStatus() {
  if (!state.session?.authenticated) {
    showToast("Login with Telegram first.", false);
    return;
  }

  elements.refreshStatusBtn.disabled = true;
  elements.refreshStatusBtn.textContent = "Checking...";

  try {
    const response = await fetch("/api/status", {
      method: "POST"
    });
    state.session = await response.json();
    renderSession();

    if (state.session?.access?.isMember) {
      showToast("Access unlocked.", true);
    }
  } finally {
    elements.refreshStatusBtn.disabled = false;
    elements.refreshStatusBtn.textContent = "I've Joined";
  }
}

async function logout() {
  await fetch("/auth/logout", {
    method: "POST"
  });
  state.session = null;
  hideToast();
  resetComposer();
  renderSession();
}

function buildEmailBody() {
  const values = getFormValues();
  return [
    "Dear Sir/Madam,",
    "",
    "I hope you are doing well.",
    "",
    "I am writing to request the cancellation of an EMI transaction on my HDFC credit card, as the corresponding purchase has been successfully refunded by the merchant.",
    "",
    "Please find the details below:",
    "",
    `* Cardholder Name: ${values.name}`,
    `* Date of Birth: ${values.dob}`,
    `* Last 4 Digits of Card: ${values.cardLast4}`,
    `* EMI Amount: Rs. ${values.amount}`,
    `* EMI Number / Transaction ID: ${values.transactionId}`,
    "",
    "The merchant has already processed the refund for the above transaction, and I kindly request you to cancel the associated EMI and adjust the amount accordingly in my credit card account.",
    "",
    "I would appreciate it if you could process this request at the earliest and confirm once the cancellation is completed.",
    "",
    "Please let me know if any further information or documentation is required from my end.",
    "",
    "Thank you for your support.",
    "",
    "Best regards,",
    values.name,
    values.contactNumber
  ].join("\n");
}

function buildDraft() {
  const values = getFormValues();
  return {
    subject: "Request for EMI Cancellation After Merchant Refund",
    body: buildEmailBody(),
    summary: `${values.name} - Rs. ${values.amount} - ${values.transactionId}`
  };
}

function renderDraftState() {
  const hasDraft = Boolean(state.draft);
  elements.composeState.classList.toggle("hidden", hasDraft);
  elements.readyState.classList.toggle("hidden", !hasDraft);

  if (!hasDraft) {
    elements.readySummary.textContent = "The email draft is prepared and ready to open or copy.";
    return;
  }

  elements.readySummary.textContent = state.draft.summary;
}

function prepareDraft(event) {
  event.preventDefault();

  if (!state.session?.access?.unlocked) {
    showToast("Join the Telegram channel first.", false);
    return;
  }

  if (!elements.mailForm.reportValidity()) {
    return;
  }

  state.draft = buildDraft();
  renderDraftState();
}

async function copyTemplate() {
  if (!state.session?.access?.unlocked || !state.draft) {
    showToast("Prepare the email first.", false);
    return;
  }

  await navigator.clipboard.writeText(state.draft.body);
  showToast("Email template copied.", true);
}

function openEmailClient() {
  if (!state.session?.access?.unlocked || !state.draft) {
    showToast("Prepare the email first.", false);
    return;
  }

  const mailto = `mailto:${encodeURIComponent(state.config.hdfcEmail)}?subject=${encodeURIComponent(state.draft.subject)}&body=${encodeURIComponent(state.draft.body)}`;
  window.location.href = mailto;
}

function resetComposer() {
  state.draft = null;
  elements.mailForm.reset();
  renderDraftState();
}

function getFormValues() {
  const formData = new FormData(elements.mailForm);
  return {
    name: String(formData.get("name") || "").trim(),
    dob: String(formData.get("dob") || "").trim(),
    cardLast4: String(formData.get("cardLast4") || "").trim(),
    amount: String(formData.get("amount") || "").trim(),
    transactionId: String(formData.get("transactionId") || "").trim(),
    contactNumber: String(formData.get("contactNumber") || "").trim()
  };
}

function showToast(message, success) {
  elements.toast.textContent = message;
  elements.toast.classList.remove("hidden", "success");
  if (success) {
    elements.toast.classList.add("success");
  }
}

function hideToast() {
  elements.toast.classList.add("hidden");
  elements.toast.classList.remove("success");
  elements.toast.textContent = "";
}

function showUrlMessages() {
  const params = new URLSearchParams(window.location.search);
  const authError = params.get("authError");

  if (authError) {
    showToast(`Telegram login failed: ${authError}`, false);
    params.delete("authError");
    const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
    window.history.replaceState({}, "", nextUrl);
  }
}
