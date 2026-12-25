/**
 * Every user-visible dashboard string, in English and Tamil. One entry per key: a key without
 * both languages fails the type check, and tests/unit/i18n.test.ts checks that both sides are
 * filled in and use the same {placeholders}.
 *
 * Tamil is written the way health-department staff in Tamil Nadu speak at work: plain words,
 * with common technical terms (Excel, CSV, Supabase, URL, ID, E.164) left as they are.
 */

export type Lang = 'en' | 'ta';
type Entry = { en: string; ta: string };

export const messages = {
  // Language switch and app shell
  'lang.switch': { en: 'தமிழ்', ta: 'EN' },
  'lang.switchLabel': { en: 'Show the dashboard in Tamil', ta: 'டாஷ்போர்டை ஆங்கிலத்தில் காட்டு' },
  'lang.tamil': { en: 'Tamil', ta: 'தமிழ்' },
  'lang.english': { en: 'English', ta: 'ஆங்கிலம்' },
  'nav.overview': { en: 'Overview', ta: 'கண்ணோட்டம்' },
  'nav.contacts': { en: 'Contacts', ta: 'தொடர்புகள்' },
  'nav.calls': { en: 'Calls & campaigns', ta: 'அழைப்புகள்' },
  'nav.reports': { en: 'Reports', ta: 'அறிக்கைகள்' },
  'nav.urgent': { en: 'Urgent queue', ta: 'அவசர வரிசை' },
  'nav.advisories': { en: 'Advisories', ta: 'சுகாதார அறிவிப்புகள்' },
  'nav.hospitals': { en: 'Hospital directory', ta: 'மருத்துவமனை பட்டியல்' },
  'nav.surveillance': { en: 'Surveillance', ta: 'கண்காணிப்பு' },
  'nav.settings': { en: 'Settings', ta: 'அமைப்புகள்' },
  'nav.voice-test': { en: 'Voice test', ta: 'குரல் சோதனை' },
  'nav.web-voice': { en: 'Voice demo', ta: 'குரல் டெமோ' },
  'nav.label': { en: 'Main menu', ta: 'முதன்மை மெனு' },
  'shell.workspaceLabel': { en: 'OPERATOR WORKSPACE', ta: 'பணியாளர் பணியிடம்' },
  'shell.demoOffline': { en: 'Demo mode · offline', ta: 'டெமோ நிலை · ஆஃப்லைன்' },
  'shell.connected': { en: 'Connected workspace', ta: 'இணைக்கப்பட்ட பணியிடம்' },
  'shell.private': {
    en: 'Data is private to this workspace',
    ta: 'தரவு இந்தப் பணியிடத்துக்கு மட்டுமே',
  },
  'shell.workspace': { en: 'Workspace', ta: 'பணியிடம்' },
  'shell.callDetail': { en: 'Call detail', ta: 'அழைப்பு விவரம்' },
  'shell.indiaTime': { en: 'India time', ta: 'இந்திய நேரம்' },
  'shell.signOut': { en: 'Sign out', ta: 'வெளியேறு' },
  'shell.demoTitle': { en: 'DEMO MODE', ta: 'டெமோ நிலை' },
  'shell.demoText': {
    en: 'Dashboard demo data stays in this browser session and no phone calls are placed. A real Voice demo conversation needs a signed-in workspace.',
    ta: 'டெமோ தரவு இந்த உலாவி அமர்வில் மட்டுமே இருக்கும்; தொலைபேசி அழைப்பு எதுவும் செய்யப்படாது. உண்மையான குரல் டெமோ உரையாடலுக்கு உள்நுழைந்த பணியிடம் தேவை.',
  },
  'shell.aboutDemo': { en: 'About demo', ta: 'டெமோ பற்றி' },
  'shell.dismissNotice': { en: 'Dismiss notice', ta: 'அறிவிப்பை மூடு' },
  'common.loading': { en: 'Loading…', ta: 'ஏற்றப்படுகிறது…' },
  'common.unknownContact': { en: 'Unknown contact', ta: 'தெரியாத தொடர்பு' },
  'common.edit': { en: 'Edit', ta: 'திருத்து' },
  'common.delete': { en: 'Delete', ta: 'நீக்கு' },
  'common.cancel': { en: 'Cancel', ta: 'ரத்து' },
  'common.editTitle': { en: 'Edit {name}', ta: '{name}: திருத்து' },
  'common.records': { en: '{count} records', ta: '{count} பதிவுகள்' },
  'common.privateTag': { en: 'Private to this workspace', ta: 'இந்தப் பணியிடத்துக்கு மட்டும்' },
  'common.recording': { en: 'Recording', ta: 'ஒலிப்பதிவு' },
  'common.download': { en: 'Download', ta: 'பதிவிறக்கு' },
  'common.you': { en: 'You', ta: 'நீங்கள்' },
  'common.agent': { en: 'NALAM AI', ta: 'நலம் AI' },
  'common.noTranscript': { en: 'No transcript yet', ta: 'இன்னும் உரையாடல் பதிவு இல்லை' },
  'common.session': { en: 'SESSION', ta: 'அமர்வு' },
  'common.liveTranscript': { en: 'LIVE TRANSCRIPT', ta: 'நேரடி உரையாடல் பதிவு' },
  'common.conversation': { en: 'Conversation', ta: 'உரையாடல்' },
  'common.transcript': { en: 'Transcript', ta: 'உரையாடல் பதிவு' },

  // Table column headings shared by several pages
  'col.select': { en: 'Select', ta: 'தேர்வு' },
  'col.name': { en: 'Name', ta: 'பெயர்' },
  'col.phone': { en: 'Phone', ta: 'தொலைபேசி' },
  'col.area': { en: 'Area', ta: 'பகுதி' },
  'col.language': { en: 'Language', ta: 'மொழி' },
  'col.callConsent': { en: 'Call consent', ta: 'அழைப்பு ஒப்புதல்' },
  'col.actions': { en: 'Actions', ta: 'செயல்கள்' },
  'col.action': { en: 'Action', ta: 'நடவடிக்கை' },
  'col.contact': { en: 'Contact', ta: 'தொடர்பு' },
  'col.started': { en: 'Started', ta: 'தொடங்கிய நேரம்' },
  'col.status': { en: 'Status', ta: 'நிலை' },
  'col.outcome': { en: 'Outcome', ta: 'முடிவு' },
  'col.callOutcome': { en: 'Call outcome', ta: 'அழைப்பு முடிவு' },
  'col.consent': { en: 'Consent', ta: 'ஒப்புதல்' },
  'col.review': { en: 'Review', ta: 'பார்வை' },
  'col.reported': { en: 'What was reported', ta: 'தெரிவிக்கப்பட்டது' },
  'col.received': { en: 'Received', ta: 'பெற்ற நேரம்' },
  'col.symptomsReported': { en: 'Symptoms reported', ta: 'தெரிவித்த அறிகுறிகள்' },
  'col.date': { en: 'Date', ta: 'தேதி' },
  'col.fever': { en: 'Fever', ta: 'காய்ச்சல்' },
  'col.symptoms': { en: 'Symptoms', ta: 'அறிகுறிகள்' },
  'col.emergency': { en: 'Emergency', ta: 'அவசரம்' },
  'col.transcript': { en: 'Transcript', ta: 'உரையாடல் பதிவு' },
  'col.healthTopic': { en: 'Health topic', ta: 'சுகாதாரத் தலைப்பு' },
  'col.severity': { en: 'Severity', ta: 'தீவிரம்' },
  'col.validity': { en: 'Validity', ta: 'செல்லுபடி' },
  'col.source': { en: 'Source', ta: 'ஆதாரம்' },
  'col.districtWard': { en: 'District / ward', ta: 'மாவட்டம் / வார்டு' },
  'col.feverReports': { en: 'Fever reports', ta: 'காய்ச்சல் பதிவுகள்' },
  'col.reached': { en: 'Reached reports', ta: 'தொடர்புகொண்ட பதிவுகள்' },
  'col.rate': { en: 'Rate', ta: 'விகிதம்' },
  'col.windowEnd': { en: 'Window end', ta: 'கால முடிவு' },
  'col.calls': { en: 'Calls', ta: 'அழைப்புகள்' },
  'col.noFever': { en: 'No fever', ta: 'காய்ச்சல் இல்லை' },
  'col.serious': { en: 'Danger / possible dengue', ta: 'அபாயம் / டெங்கு சந்தேகம்' },
  'col.mapColour': { en: 'Map colour', ta: 'வரைபட வண்ணம்' },
  'col.sources': { en: 'Calls behind it', ta: 'அடிப்படை அழைப்புகள்' },
  'col.facility': { en: 'Facility', ta: 'நிலையம்' },
  'col.type': { en: 'Type', ta: 'வகை' },
  'col.address': { en: 'Address', ta: 'முகவரி' },

  // Status, outcome and consent values stored in the database (shown translated)
  'status.no_answer': { en: 'No answer', ta: 'பதில் இல்லை' },
  'status.simulated': { en: 'Mock simulation', ta: 'மாதிரி ஓட்டம்' },
  'status.completed': { en: 'completed', ta: 'முடிந்தது' },
  'status.failed': { en: 'failed', ta: 'தோல்வி' },
  'status.active': { en: 'active', ta: 'நடப்பில்' },
  'status.urgent': { en: 'urgent', ta: 'அவசரம்' },
  'status.handled': { en: 'handled', ta: 'கவனிக்கப்பட்டது' },
  'status.open': { en: 'open', ta: 'திறந்துள்ளது' },
  'status.ack': { en: 'acknowledged', ta: 'பார்க்கப்பட்டது' },
  'status.closed': { en: 'closed', ta: 'மூடப்பட்டது' },
  'outcome.completed': { en: 'completed', ta: 'முடிந்தது' },
  'outcome.declined': { en: 'declined', ta: 'மறுத்தார்' },
  'outcome.abusive': { en: 'abusive', ta: 'தகாத பேச்சு' },
  'outcome.time_limit': { en: 'time limit', ta: 'நேர வரம்பு முடிந்தது' },
  'outcome.urgent_handed_off': {
    en: 'urgent handed off',
    ta: 'அவசரம்: உடனடி உதவிக்கு வழிகாட்டப்பட்டது',
  },
  'outcome.failed': { en: 'failed', ta: 'தோல்வி' },
  'outcome.outcome_unknown': { en: 'outcome unknown', ta: 'முடிவு தெரியவில்லை' },
  'consent.given': { en: 'given', ta: 'அளித்தார்' },
  'consent.declined': { en: 'declined', ta: 'மறுத்தார்' },
  'consent.unknown': { en: 'unknown', ta: 'தெரியவில்லை' },

  // Login
  'login.tagline': { en: 'community health', ta: 'சமூக சுகாதாரம்' },
  'login.eyebrow': { en: 'HEALTH OPERATIONS', ta: 'சுகாதாரப் பணிகள்' },
  'login.title': {
    en: 'Good care starts with clear information.',
    ta: 'நல்ல கவனிப்பு தெளிவான தகவலில் தொடங்குகிறது.',
  },
  'login.subtitle': {
    en: 'Sign in to manage consented outreach, health advisories and urgent follow-up.',
    ta: 'ஒப்புதலுடன் செய்யும் அழைப்புகள், சுகாதார அறிவிப்புகள், அவசரத் தொடர் நடவடிக்கைகளை நிர்வகிக்க உள்நுழையுங்கள்.',
  },
  'login.demoBadge': { en: 'LOCAL DEMO', ta: 'உள்ளூர் டெமோ' },
  'login.demoText': {
    en: 'No account or external service is used. Demo data remains in this browser session.',
    ta: 'கணக்கோ வெளிச் சேவையோ பயன்படுத்தப்படவில்லை. டெமோ தரவு இந்த உலாவி அமர்வில் மட்டுமே இருக்கும்.',
  },
  'login.enterDemo': { en: 'Enter demo dashboard', ta: 'டெமோ டாஷ்போர்டைத் திற' },
  'login.email': { en: 'Email address', ta: 'மின்னஞ்சல் முகவரி' },
  'login.password': { en: 'Password', ta: 'கடவுச்சொல்' },
  'login.signIn': { en: 'Sign in', ta: 'உள்நுழை' },
  'login.authNote': {
    en: 'Authentication is handled by Supabase Auth.',
    ta: 'உள்நுழைவை Supabase Auth கையாளுகிறது.',
  },
  'login.configMissing': {
    en: 'Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable sign in.',
    ta: 'உள்நுழைவை இயக்க VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY ஆகியவற்றை அமைக்கவும்.',
  },
  'login.footerConsent': { en: 'Consent-led outreach', ta: 'ஒப்புதலுடன் மட்டுமே அழைப்பு' },
  'login.footerSecure': { en: 'Secure operator access', ta: 'பாதுகாப்பான பணியாளர் அணுகல்' },
  'login.artTagline': { en: 'Care. Clarity. Community.', ta: 'அக்கறை. தெளிவு. சமூகம்.' },
  'login.note1': { en: 'Listen with care', ta: 'அக்கறையுடன் கேளுங்கள்' },
  'login.note2': { en: 'Share verified guidance', ta: 'சரிபார்த்த வழிகாட்டுதலைப் பகிருங்கள்' },
  'login.artFooter': { en: 'PUBLIC HEALTH · TAMIL NADU', ta: 'பொது சுகாதாரம் · தமிழ்நாடு' },

  // Notices after dashboard actions
  'notice.loadFailed': {
    en: 'Some dashboard data could not be loaded. Check the Supabase connection and row policies.',
    ta: 'டாஷ்போர்டு தரவில் சில பகுதிகளை ஏற்ற முடியவில்லை. Supabase இணைப்பையும் row policy அமைப்புகளையும் சரிபாருங்கள்.',
  },
  'notice.demoActive': {
    en: 'Demo mode is active. No real calls or citizen records are used.',
    ta: 'டெமோ நிலை இயக்கத்தில் உள்ளது. உண்மையான அழைப்புகளோ பொதுமக்கள் பதிவுகளோ பயன்படுத்தப்படவில்லை.',
  },
  'notice.demoAbout': {
    en: 'Demo mode uses synthetic local data only.',
    ta: 'டெமோ நிலை இந்தக் கணினியில் உள்ள மாதிரித் தரவை மட்டுமே பயன்படுத்துகிறது.',
  },
  'notice.csvLine': { en: 'Line {line}:', ta: 'வரி {line}:' },
  'notice.noValidRows': { en: 'No valid rows.', ta: 'சரியான வரிகள் இல்லை.' },
  'notice.importedDemoOne': {
    en: '{count} contact imported into this local demo.',
    ta: '{count} தொடர்பு இந்த டெமோவில் இறக்குமதி செய்யப்பட்டது.',
  },
  'notice.importedDemoOther': {
    en: '{count} contacts imported into this local demo.',
    ta: '{count} தொடர்புகள் இந்த டெமோவில் இறக்குமதி செய்யப்பட்டன.',
  },
  'notice.imported': {
    en: '{count} contacts imported.',
    ta: '{count} தொடர்புகள் இறக்குமதி செய்யப்பட்டன.',
  },
  'notice.rowsSkipped': { en: '{count} row(s) skipped.', ta: '{count} வரி(கள்) தவிர்க்கப்பட்டன.' },
  'notice.importFailed': { en: 'Import failed: {error}', ta: 'இறக்குமதி தோல்வி: {error}' },
  'notice.contactNotAdded': {
    en: 'Contact could not be added.',
    ta: 'தொடர்பைச் சேர்க்க முடியவில்லை.',
  },
  'notice.addContactFailed': {
    en: 'Could not add contact: {error}',
    ta: 'தொடர்பைச் சேர்க்க முடியவில்லை: {error}',
  },
  'notice.contactAdded': {
    en: 'Contact added. Permission to call is separate from consent to note health answers, which is asked on the call.',
    ta: 'தொடர்பு சேர்க்கப்பட்டது. அழைக்கும் அனுமதி வேறு; உடல்நலப் பதில்களைக் குறித்துக்கொள்ளும் ஒப்புதல் வேறு. அந்த ஒப்புதல் அழைப்பின்போது கேட்கப்படும்.',
  },
  'notice.updateContactFailed': {
    en: 'Could not update contact: {error}',
    ta: 'தொடர்பைப் புதுப்பிக்க முடியவில்லை: {error}',
  },
  'notice.contactUpdated': { en: 'Contact updated.', ta: 'தொடர்பு புதுப்பிக்கப்பட்டது.' },
  'notice.deleteContactFailed': {
    en: 'Could not delete contact: {error}',
    ta: 'தொடர்பை நீக்க முடியவில்லை: {error}',
  },
  'notice.contactDeleted': {
    en: 'Contact deleted. Call history is retained.',
    ta: 'தொடர்பு நீக்கப்பட்டது. அழைப்பு வரலாறு அப்படியே உள்ளது.',
  },
  'notice.selectConsented': {
    en: 'Select at least one contact with explicit call consent.',
    ta: 'அழைப்பு ஒப்புதல் உள்ள குறைந்தது ஒரு தொடர்பையாவது தேர்ந்தெடுக்கவும்.',
  },
  'notice.remaining': {
    en: '{count} more contact(s) stay selected; start again after these finish.',
    ta: 'மேலும் {count} தொடர்பு(கள்) தேர்விலேயே உள்ளன; இவை முடிந்ததும் மீண்டும் தொடங்குங்கள்.',
  },
  'notice.callWindow': {
    en: 'Live calls are allowed only between {start} and {end} India time.',
    ta: 'நேரடி அழைப்புகள் இந்திய நேரப்படி {start} முதல் {end} வரை மட்டுமே அனுமதிக்கப்படும்.',
  },
  'notice.simulationsOne': {
    en: '{count} campaign simulation created. No phone calls were placed.',
    ta: '{count} பிரச்சார மாதிரி ஓட்டம் உருவாக்கப்பட்டது. தொலைபேசி அழைப்பு எதுவும் செய்யப்படவில்லை.',
  },
  'notice.simulationsOther': {
    en: '{count} campaign simulations created. No phone calls were placed.',
    ta: '{count} பிரச்சார மாதிரி ஓட்டங்கள் உருவாக்கப்பட்டன. தொலைபேசி அழைப்பு எதுவும் செய்யப்படவில்லை.',
  },
  'notice.trialRestricted': {
    en: 'The telephony provider does not allow the audio-stream connection for this account (twilio_trial_parameters_restricted). No call was placed.',
    ta: 'இந்தக் கணக்குக்கு ஒலி இணைப்பைத் தொலைபேசிச் சேவை அனுமதிக்கவில்லை (twilio_trial_parameters_restricted). அழைப்பு எதுவும் செய்யப்படவில்லை.',
  },
  'notice.failureStage': { en: '{code} at {stage}', ta: '{code} ({stage} நிலையில்)' },
  'notice.callsStarted': {
    en: '{count} call(s) started by this campaign.',
    ta: 'இந்தப் பிரச்சாரத்தில் {count} அழைப்பு(கள்) தொடங்கின.',
  },
  'notice.onLine': {
    en: '{count} call(s) on the line now.',
    ta: 'இப்போது {count} அழைப்பு(கள்) நடப்பில் உள்ளன.',
  },
  'notice.pendingRetry': {
    en: '{count} contact(s) remain selected; retry after active calls finish.',
    ta: '{count} தொடர்பு(கள்) தேர்விலேயே உள்ளன; நடப்பு அழைப்புகள் முடிந்ததும் மீண்டும் முயலுங்கள்.',
  },
  'notice.queued': {
    en: '{count} contact(s) queued; they are called automatically as lines free up.',
    ta: '{count} தொடர்பு(கள்) வரிசையில் உள்ளன; இணைப்புகள் காலியானதும் தானாக அழைக்கப்படும்.',
  },
  'notice.callsFailed': {
    en: '{count} call(s) failed.',
    ta: '{count} அழைப்பு(கள்) தோல்வியடைந்தன.',
  },
  'notice.diagnostic': { en: 'Diagnostic: {details}.', ta: 'காரணம்: {details}.' },
  'notice.reviewLog': {
    en: 'Review the call log before retrying.',
    ta: 'மீண்டும் முயலும் முன் அழைப்புப் பதிவைப் பாருங்கள்.',
  },
  'notice.campaignFailed': {
    en: 'Campaign could not start: {error}',
    ta: 'பிரச்சாரத்தைத் தொடங்க முடியவில்லை: {error}',
  },
  'notice.ackFailed': {
    en: 'Could not acknowledge alert: {error}',
    ta: 'அவசர அழைப்பைக் கவனித்ததாகக் குறிக்க முடியவில்லை: {error}',
  },
  'notice.markHandledFailed': {
    en: 'Could not mark the call handled: {error}',
    ta: 'அழைப்பைக் கவனித்ததாகக் குறிக்க முடியவில்லை: {error}',
  },
  'notice.ackSignalFailed': {
    en: 'Could not acknowledge signal: {error}',
    ta: 'சமிக்ஞையைப் பார்த்ததாகக் குறிக்க முடியவில்லை: {error}',
  },
  'notice.demoSettings': {
    en: 'Demo settings are local to this session.',
    ta: 'டெமோ அமைப்புகள் இந்த அமர்வில் மட்டுமே.',
  },
  'notice.settingsFailed': {
    en: 'Settings were not saved: {error}',
    ta: 'அமைப்புகள் சேமிக்கப்படவில்லை: {error}',
  },
  'notice.settingsSaved': { en: 'Settings saved.', ta: 'அமைப்புகள் சேமிக்கப்பட்டன.' },
  'notice.addAdvisoryFailed': {
    en: 'Could not add advisory: {error}',
    ta: 'அறிவிப்பைச் சேர்க்க முடியவில்லை: {error}',
  },
  'notice.advisoryAdded': { en: 'Advisory added.', ta: 'அறிவிப்பு சேர்க்கப்பட்டது.' },
  'notice.updateAdvisoryFailed': {
    en: 'Could not update advisory: {error}',
    ta: 'அறிவிப்பைப் புதுப்பிக்க முடியவில்லை: {error}',
  },
  'notice.advisoryUpdated': { en: 'Advisory updated.', ta: 'அறிவிப்பு புதுப்பிக்கப்பட்டது.' },
  'notice.deleteAdvisoryFailed': {
    en: 'Could not delete advisory: {error}',
    ta: 'அறிவிப்பை நீக்க முடியவில்லை: {error}',
  },
  'notice.advisoryDeleted': { en: 'Advisory deleted.', ta: 'அறிவிப்பு நீக்கப்பட்டது.' },
  'confirm.deleteContact': {
    en: 'Delete contact {name}? Existing call records will remain.',
    ta: '{name} தொடர்பை நீக்கவா? ஏற்கனவே உள்ள அழைப்புப் பதிவுகள் அப்படியே இருக்கும்.',
  },
  'confirm.deleteAdvisory': {
    en: 'Delete advisory {name}?',
    ta: '{name} அறிவிப்பை நீக்கவா?',
  },

  // CSV validation reasons (from src/domain/data.ts), shown translated
  'csv.noRows': { en: 'No contact rows found.', ta: 'தொடர்பு வரிகள் எதுவும் இல்லை.' },
  'csv.missingColumns': {
    en: 'Missing columns: {columns}',
    ta: 'இல்லாத நெடுவரிசைகள்: {columns}',
  },
  'csv.nameRequired': { en: 'Name is required.', ta: 'பெயர் கட்டாயம்.' },
  'csv.phoneFormat': {
    en: 'Phone must be in E.164 format.',
    ta: 'தொலைபேசி எண் E.164 வடிவில் இருக்க வேண்டும்.',
  },
  'csv.duplicate': {
    en: 'Duplicate phone number; row skipped.',
    ta: 'ஏற்கனவே உள்ள தொலைபேசி எண்; வரி தவிர்க்கப்பட்டது.',
  },

  // Overview
  'overview.eyebrow': { en: 'FIELD PICTURE', ta: 'களநிலை' },
  'overview.title': { en: 'Community health overview', ta: 'சமூக சுகாதாரக் கண்ணோட்டம்' },
  'overview.description': {
    en: 'A clear view of consented outreach and follow-up across your service area.',
    ta: 'உங்கள் சேவைப் பகுதியில் ஒப்புதலுடன் செய்த அழைப்புகளும் தொடர் கவனிப்பும் ஒரே பார்வையில்.',
  },
  'overview.updated': { en: 'Updated just now', ta: 'இப்போது புதுப்பிக்கப்பட்டது' },
  'overview.callsPlaced': { en: 'Calls placed', ta: 'செய்த அழைப்புகள்' },
  'overview.callsPlacedNote': {
    en: '{answered} answered · phone records only',
    ta: '{answered} அழைப்புகளுக்குப் பதில் · தொலைபேசிப் பதிவுகள் மட்டும்',
  },
  'overview.consentRate': { en: 'Call consent rate', ta: 'ஒப்புதல் விகிதம்' },
  'overview.consentRateNote': {
    en: 'Calls where the person said yes to the note question',
    ta: 'குறிப்பெடுக்கும் கேள்விக்கு "சரி" என்று சொன்ன அழைப்புகள்',
  },
  'overview.feverHouseholds': { en: 'Households reporting fever', ta: 'காய்ச்சல் உள்ள வீடுகள்' },
  'overview.feverNote': {
    en: 'From consented symptom reports',
    ta: 'ஒப்புதலுடன் பெற்ற அறிகுறிப் பதிவுகளிலிருந்து',
  },
  'overview.urgent': { en: 'Urgent follow-ups', ta: 'அவசரத் தொடர் நடவடிக்கைகள்' },
  'overview.urgentNote': {
    en: 'Awaiting operator acknowledgement',
    ta: 'பணியாளர் கவனிப்புக்குக் காத்திருக்கின்றன',
  },
  'overview.recentEyebrow': { en: 'RECENT ACTIVITY', ta: 'சமீபத்திய செயல்பாடு' },
  'overview.latestCalls': { en: 'Latest calls', ta: 'சமீபத்திய அழைப்புகள்' },
  'overview.total': { en: '{count} total', ta: 'மொத்தம் {count}' },
  'overview.noCalls': { en: 'No calls yet', ta: 'இன்னும் அழைப்புகள் இல்லை' },
  'overview.noCallsMessage': {
    en: 'Import consented contacts and start a campaign when you are ready.',
    ta: 'ஒப்புதல் அளித்த தொடர்புகளை இறக்குமதி செய்து, தயாரானதும் பிரச்சாரத்தைத் தொடங்குங்கள்.',
  },
  'overview.surveillanceEyebrow': { en: 'SURVEILLANCE', ta: 'கண்காணிப்பு' },
  'overview.signalsTitle': { en: 'Signals for review', ta: 'ஆய்வுக்கான சமிக்ஞைகள்' },
  'overview.signalLine': {
    en: '{reports} fever reports · {rate}% signal rate',
    ta: '{reports} காய்ச்சல் பதிவுகள் · சமிக்ஞை விகிதம் {rate}%',
  },
  'overview.humanReview': { en: 'Human review', ta: 'அலுவலர் ஆய்வு' },
  'overview.noSignals': { en: 'No signals to review', ta: 'ஆய்வுக்குச் சமிக்ஞைகள் இல்லை' },
  'overview.noSignalsMessage': {
    en: 'Checked every hour from consented fever reports. No area has passed the thresholds.',
    ta: 'ஒப்புதலுடன் பெற்ற காய்ச்சல் பதிவுகள் ஒவ்வொரு மணி நேரமும் சரிபார்க்கப்படுகின்றன. எந்தப் பகுதியும் வரம்புகளைத் தாண்டவில்லை.',
  },
  'overview.signalFootnote': {
    en: 'Signals support human review; they are not confirmed outbreaks.',
    ta: 'சமிக்ஞைகள் அலுவலர் ஆய்வுக்கு உதவ மட்டுமே; அவை உறுதிசெய்யப்பட்ட நோய்ப் பரவல் அல்ல.',
  },
  'overview.getStarted': { en: 'GET STARTED', ta: 'தொடங்குங்கள்' },
  'overview.buildCampaign': {
    en: 'Build a consent-first campaign',
    ta: 'ஒப்புதலை முதன்மையாகக் கொண்ட பிரச்சாரம்',
  },
  'overview.buildCampaignText': {
    en: 'Import your contact list, confirm call consent, then review each call and follow-up.',
    ta: 'தொடர்புப் பட்டியலை இறக்குமதி செய்து, அழைப்பு ஒப்புதலை உறுதிசெய்து, பிறகு ஒவ்வொரு அழைப்பையும் தொடர் நடவடிக்கையையும் பாருங்கள்.',
  },
  'overview.addContacts': { en: 'Add contacts', ta: 'தொடர்புகளைச் சேர்' },
  'overview.dataNote': { en: 'DATA NOTE', ta: 'தரவுக் குறிப்பு' },
  'overview.dataNoteText': {
    en: 'Advisories are entered by staff from official sources only; the agent never states an alert that is not in that list.',
    ta: 'சுகாதார அறிவிப்புகளைப் பணியாளர்கள் அதிகாரப்பூர்வ ஆதாரங்களிலிருந்து மட்டுமே பதிவு செய்கிறார்கள்; அந்தப் பட்டியலில் இல்லாத எச்சரிக்கையை உதவியாளர் ஒருபோதும் சொல்லாது.',
  },
  'overview.clinicalNote': {
    en: 'Health guidance is informational and does not replace clinical care.',
    ta: 'சுகாதார வழிகாட்டுதல் தகவலுக்கு மட்டுமே; மருத்துவச் சிகிச்சைக்கு மாற்று அல்ல.',
  },

  // Contacts
  'contacts.eyebrow': { en: 'PEOPLE & PERMISSION', ta: 'நபர்களும் அனுமதியும்' },
  'contacts.title': { en: 'Contacts', ta: 'தொடர்புகள்' },
  'contacts.description': {
    en: 'Maintain the minimum contact details needed for outreach. Call consent is off by default.',
    ta: 'அழைப்புக்குத் தேவையான குறைந்தபட்ச விவரங்களை மட்டும் வைத்திருங்கள். அழைப்பு ஒப்புதல் இயல்பாக "இல்லை" என்றே இருக்கும்.',
  },
  'contacts.importCsv': { en: 'Import CSV', ta: 'CSV இறக்குமதி' },
  'contacts.add': { en: 'Add contact', ta: 'தொடர்பைச் சேர்' },
  'contacts.name': { en: 'Name', ta: 'பெயர்' },
  'contacts.phone': { en: 'Phone (E.164)', ta: 'தொலைபேசி (E.164)' },
  'contacts.district': { en: 'District', ta: 'மாவட்டம்' },
  'contacts.consentLabel': {
    en: 'Caller has consented to be called',
    ta: 'இவரை அழைக்க ஒப்புதல் பெறப்பட்டுள்ளது',
  },
  'contacts.save': { en: 'Save contact', ta: 'தொடர்பைச் சேமி' },
  'contacts.csvEyebrow': { en: 'CSV IMPORT', ta: 'CSV இறக்குமதி' },
  'contacts.csvTitle': { en: 'Bring in a contact list', ta: 'தொடர்புப் பட்டியலைச் சேர்க்கவும்' },
  'contacts.csvRequired': { en: 'Required columns:', ta: 'கட்டாய நெடுவரிசைகள்:' },
  'contacts.csvOptional': {
    en: 'Optional: district, ward, pincode, preferred_language, consent_to_call.',
    ta: 'விருப்பமானவை: district, ward, pincode, preferred_language, consent_to_call.',
  },
  'contacts.csvAria': { en: 'Contact CSV', ta: 'தொடர்பு CSV' },
  'contacts.csvHint': {
    en: 'Phones must use E.164 format. Duplicate numbers are skipped.',
    ta: 'தொலைபேசி எண்கள் E.164 வடிவில் இருக்க வேண்டும். ஏற்கனவே உள்ள எண்கள் தவிர்க்கப்படும்.',
  },
  'contacts.importButton': { en: 'Import contacts', ta: 'தொடர்புகளை இறக்குமதி செய்' },
  'contacts.directory': { en: 'Contact directory', ta: 'தொடர்புப் பட்டியல்' },
  'contacts.counts': {
    en: '{total} records · {consented} with call consent',
    ta: '{total} பதிவுகள் · {consented} பேருக்கு அழைப்பு ஒப்புதல்',
  },
  'contacts.selectAria': { en: 'Select {name}', ta: '{name}: தேர்ந்தெடு' },
  'contacts.consented': { en: '✓ Consented', ta: '✓ ஒப்புதல் உண்டு' },
  'contacts.notConsented': { en: 'Not consented', ta: 'ஒப்புதல் இல்லை' },
  'contacts.emptyTitle': {
    en: 'Your contact list is empty',
    ta: 'தொடர்புப் பட்டியல் காலியாக உள்ளது',
  },
  'contacts.emptyMessage': {
    en: 'Add one contact or import a CSV. Call permission remains off unless it was explicitly provided.',
    ta: 'ஒரு தொடர்பைச் சேர்க்கவும் அல்லது CSV-ஐ இறக்குமதி செய்யவும். வெளிப்படையாக அனுமதி தரப்படாவிட்டால் அழைப்பு அனுமதி "இல்லை" என்றே இருக்கும்.',
  },

  // Calls and campaigns
  'calls.eyebrow': { en: 'OUTREACH', ta: 'மக்கள் தொடர்பு' },
  'calls.title': { en: 'Campaigns & calls', ta: 'பிரச்சாரங்களும் அழைப்புகளும்' },
  'calls.descLive': {
    en: 'Each campaign uses the same single-call path. Only contacts with recorded permission are eligible.',
    ta: 'ஒவ்வொரு பிரச்சாரமும் ஒற்றை அழைப்பின் அதே வழியில் செல்கிறது. அனுமதி பதிவான தொடர்புகள் மட்டுமே தகுதியானவை.',
  },
  'calls.descSim': {
    en: 'Campaigns are simulated. Only contacts with recorded permission are eligible.',
    ta: 'பிரச்சாரங்கள் மாதிரி ஓட்டமாக மட்டுமே நடக்கின்றன. அனுமதி பதிவான தொடர்புகள் மட்டுமே தகுதியானவை.',
  },
  'calls.preparing': { en: 'Preparing…', ta: 'தயாராகிறது…' },
  'calls.startCampaign': { en: '▶  Start campaign', ta: '▶  பிரச்சாரத்தைத் தொடங்கு' },
  'calls.startMock': { en: '▶  Start mock batch', ta: '▶  மாதிரித் தொகுப்பைத் தொடங்கு' },
  'calls.callingHours': {
    en: 'Calling hours: {start}–{end} India time',
    ta: 'அழைப்பு நேரம்: இந்திய நேரப்படி {start}–{end}',
  },
  'calls.liveNotice': {
    en: 'Live campaigns are blocked outside the calling window. Live campaigns send calls through the configured telephony provider to the selected consented contacts.',
    ta: 'அழைப்பு நேரத்துக்கு வெளியே நேரடிப் பிரச்சாரங்கள் தடுக்கப்படும். நேரடிப் பிரச்சாரங்கள், அமைக்கப்பட்ட தொலைபேசிச் சேவை வழியாக, தேர்ந்தெடுத்த ஒப்புதல் உள்ள தொடர்புகளை அழைக்கும்.',
  },
  'calls.windowOpen': { en: 'WINDOW OPEN', ta: 'அழைப்பு நேரம்' },
  'calls.windowClosed': { en: 'WINDOW CLOSED', ta: 'அழைப்பு நேரம் இல்லை' },
  'calls.simOnly': {
    en: 'Simulation only — no phone calls are placed',
    ta: 'மாதிரி ஓட்டம் மட்டும்: தொலைபேசி அழைப்பு எதுவும் செய்யப்படாது',
  },
  'calls.simText': {
    en: 'Real telephone calling is a future feature that requires a separately configured telephony provider. To talk with NALAM now, use the browser Voice demo.',
    ta: 'உண்மையான தொலைபேசி அழைப்பு பின்னர் வரும் வசதி; அதற்குத் தனியாக அமைக்கப்பட்ட தொலைபேசிச் சேவை தேவை. இப்போது நலத்துடன் பேச, உலாவியில் உள்ள குரல் டெமோவைப் பயன்படுத்துங்கள்.',
  },
  'calls.openVoiceDemo': { en: 'Open Voice demo', ta: 'குரல் டெமோவைத் திற' },
  'calls.eligibleEyebrow': { en: 'ELIGIBLE AUDIENCE', ta: 'தகுதியான நபர்கள்' },
  'calls.chooseContacts': { en: 'Choose contacts', ta: 'தொடர்புகளைத் தேர்ந்தெடுங்கள்' },
  'calls.eligibleCount': { en: '{count} eligible', ta: '{count} பேர் தகுதி' },
  'calls.onlyConsented': {
    en: 'Only records with explicit call consent can be selected.',
    ta: 'வெளிப்படையான அழைப்பு ஒப்புதல் உள்ள பதிவுகளை மட்டுமே தேர்ந்தெடுக்க முடியும்.',
  },
  'calls.areaMissing': { en: 'Area not provided', ta: 'பகுதி தரப்படவில்லை' },
  'calls.consented': { en: 'Consented', ta: 'ஒப்புதல் உண்டு' },
  'calls.noEligible': {
    en: 'No contacts ready for outreach',
    ta: 'அழைக்கத் தயாரான தொடர்புகள் இல்லை',
  },
  'calls.noEligibleMessage': {
    en: 'Add contacts and record call permission first. Permission to be called is separate from consent to note health answers, which is asked on the call.',
    ta: 'முதலில் தொடர்புகளைச் சேர்த்து அழைப்பு அனுமதியைப் பதிவு செய்யுங்கள். அழைக்கும் அனுமதி வேறு; உடல்நலப் பதில்களைக் குறித்துக்கொள்ளும் ஒப்புதல் வேறு. அந்த ஒப்புதல் அழைப்பின்போது கேட்கப்படும்.',
  },
  'calls.safeguards': { en: 'CAMPAIGN SAFEGUARDS', ta: 'பிரச்சாரப் பாதுகாப்புகள்' },
  'calls.beforeCall': { en: 'Before a call starts', ta: 'அழைப்பு தொடங்கும் முன்' },
  'calls.whatSimDoes': { en: 'What a simulation does', ta: 'மாதிரி ஓட்டம் என்ன செய்யும்' },
  'calls.guardOptIn': {
    en: 'Contact opted in to receiving a call',
    ta: 'அழைப்பைப் பெற அந்த நபர் ஒப்புக்கொண்டுள்ளார்',
  },
  'calls.guardFresh': {
    en: 'One fresh voice session per call',
    ta: 'ஒவ்வொரு அழைப்புக்கும் புதிய குரல் அமர்வு',
  },
  'calls.guardRecording': {
    en: 'Recording only after spoken consent',
    ta: 'வாய்மொழி ஒப்புதலுக்குப் பிறகே பதிவு',
  },
  'calls.guardBatch': {
    en: 'Maximum batch size: 25 contacts',
    ta: 'ஒரு தொகுப்பில் அதிகபட்சம் 25 தொடர்புகள்',
  },
  'calls.guardConcurrent': {
    en: 'Maximum concurrent calls: 3',
    ta: 'ஒரே நேரத்தில் அதிகபட்சம் 3 அழைப்புகள்',
  },
  'calls.guardSimConsent': {
    en: 'Uses only contacts with recorded call permission',
    ta: 'அழைப்பு அனுமதி பதிவான தொடர்புகளை மட்டுமே பயன்படுத்தும்',
  },
  'calls.guardSimNoCall': {
    en: 'Places no call and contacts no telephony provider',
    ta: 'எந்த அழைப்பும் செய்யாது; எந்தத் தொலைபேசிச் சேவையையும் தொடர்புகொள்ளாது',
  },
  'calls.guardSimLocal': {
    en: 'Stays in this browser tab and is left out of statistics',
    ta: 'இந்த உலாவித் தாவலில் மட்டுமே இருக்கும்; புள்ளிவிவரங்களில் சேராது',
  },
  'calls.noLiveListening': {
    en: 'No live listening is available in this dashboard.',
    ta: 'இந்த டாஷ்போர்டில் அழைப்புகளை நேரலையில் கேட்கும் வசதி இல்லை.',
  },
  'calls.history': { en: 'Call history', ta: 'அழைப்பு வரலாறு' },
  'calls.historyHint': {
    en: 'Open a call to review its report. Voice demo sessions are not listed here.',
    ta: 'அறிக்கையைப் பார்க்க ஓர் அழைப்பைத் திறக்கவும். குரல் டெமோ அமர்வுகள் இங்கே காட்டப்படாது.',
  },
  'calls.recordCounts': {
    en: '{phone} phone records · {sims} simulations',
    ta: '{phone} தொலைபேசிப் பதிவுகள் · {sims} மாதிரி ஓட்டங்கள்',
  },
  'calls.openReport': { en: 'Open report →', ta: 'அறிக்கையைத் திற →' },
  'calls.empty': { en: 'No calls to show', ta: 'காட்ட அழைப்புகள் இல்லை' },
  'calls.emptyMessage': {
    en: 'After your first campaign, call status and review links will appear here.',
    ta: 'முதல் பிரச்சாரத்துக்குப் பிறகு, அழைப்பு நிலையும் அறிக்கை இணைப்புகளும் இங்கே தோன்றும்.',
  },

  // Call detail
  'detail.back': { en: '← Back to calls', ta: '← அழைப்புகளுக்குத் திரும்பு' },
  'detail.eyebrow': { en: 'CALL RECORD', ta: 'அழைப்புப் பதிவு' },
  'detail.callId': { en: 'Call ID · {id}', ta: 'அழைப்பு ID · {id}' },
  'detail.summaryEyebrow': { en: 'POST-CALL SUMMARY', ta: 'அழைப்புக்குப் பின் சுருக்கம்' },
  'detail.captured': { en: 'What was captured', ta: 'பதிவானவை' },
  'detail.confidence': { en: 'Confidence {value}%', ta: 'நம்பகத்தன்மை {value}%' },
  'detail.recordingUnavailable': { en: 'Recording unavailable', ta: 'ஒலிப்பதிவு கிடைக்கவில்லை' },
  'detail.mockNoAudio': {
    en: 'This local simulation contains no call audio or health report. No transcript or symptom details were generated.',
    ta: 'இந்த மாதிரி ஓட்டத்தில் அழைப்பு ஒலியோ சுகாதார அறிக்கையோ இல்லை. உரையாடல் பதிவோ அறிகுறி விவரங்களோ உருவாக்கப்படவில்லை.',
  },
  'detail.noReport': {
    en: 'No post-call report is available yet.',
    ta: 'அழைப்புக்குப் பிந்தைய அறிக்கை இன்னும் தயாராகவில்லை.',
  },
  'detail.viewTranscript': { en: 'View transcript', ta: 'உரையாடல் பதிவைப் பார்' },
  'detail.symptomRecord': { en: 'Household symptom record', ta: 'வீட்டு அறிகுறிப் பதிவு' },
  'detail.feverReported': { en: 'Fever reported', ta: 'காய்ச்சல் இருப்பதாகத் தெரிவித்தார்' },
  'detail.noFeverReported': { en: 'No fever reported', ta: 'காய்ச்சல் இல்லை எனத் தெரிவித்தார்' },
  'detail.consentOnly': {
    en: 'Captured only after explicit consent.',
    ta: 'வெளிப்படையான ஒப்புதலுக்குப் பிறகே பதிவு செய்யப்பட்டது.',
  },
  'detail.audioEyebrow': { en: 'CALL AUDIO', ta: 'அழைப்பு ஒலி' },
  'detail.noAudioMock': { en: 'No audio in a mock call', ta: 'மாதிரி அழைப்பில் ஒலி இல்லை' },
  'detail.noRecording': { en: 'No recording available', ta: 'ஒலிப்பதிவு இல்லை' },
  'detail.recordingLive': {
    en: 'Audio is available only when the caller agreed to recording and the telephony provider finished processing it.',
    ta: 'அழைக்கப்பட்டவர் பதிவுக்கு ஒப்புக்கொண்டு, தொலைபேசிச் சேவை அதைச் செயலாக்கி முடித்த பிறகே ஒலி கிடைக்கும்.',
  },
  'detail.recordingInactive': {
    en: 'Phone recordings are not retrieved while phone calling is inactive.',
    ta: 'தொலைபேசி அழைப்பு இயக்கத்தில் இல்லாதபோது ஒலிப்பதிவுகள் பெறப்படுவதில்லை.',
  },
  'detail.privacy': {
    en: 'Recording access follows workspace permissions and configured retention.',
    ta: 'ஒலிப்பதிவை அணுகுவது பணியிட அனுமதிகளையும் அமைக்கப்பட்ட சேமிப்புக் காலத்தையும் பொறுத்தது.',
  },

  // Urgent queue
  'urgent.eyebrow': { en: 'HUMAN FOLLOW-UP', ta: 'பணியாளர் தொடர் நடவடிக்கை' },
  'urgent.title': { en: 'Urgent queue', ta: 'அவசர வரிசை' },
  'urgent.description': {
    en: 'When a caller reports a danger sign (breathing difficulty, bleeding, fits, a baby under 3 months with fever and so on), Nalam tells them to call 108 at once and the call lands here. A staff member follows up and marks it handled.',
    ta: 'அழைப்பில் ஒருவர் அபாய அறிகுறியைச் சொன்னால் (மூச்சுத் திணறல், இரத்தப்போக்கு, வலிப்பு, 3 மாதத்துக்குக் குறைவான குழந்தைக்குக் காய்ச்சல் போன்றவை), உடனே 108-ஐ அழைக்கும்படி நலம் சொல்லும்; அந்த அழைப்பு இங்கே வரும். பணியாளர் ஒருவர் தொடர்புகொண்டு, கவனித்ததாகக் குறிப்பார்.',
  },
  'urgent.dangerTitle': {
    en: 'Danger signs: call the family back',
    ta: 'அபாய அறிகுறிகள்: குடும்பத்தைத் திரும்ப அழையுங்கள்',
  },
  'urgent.dangerHint': {
    en: 'A staff member phones the family to check they reached a hospital or 108, then clicks Mark handled.',
    ta: 'குடும்பத்தினர் மருத்துவமனைக்கோ 108-க்கோ சென்றடைந்தார்களா என்று பணியாளர் தொலைபேசியில் கேட்டு, பிறகு "கவனித்ததாகக் குறி" அழுத்துவார்.',
  },
  'urgent.openCount': { en: '⚑ {count} open', ta: '⚑ {count} நிலுவையில்' },
  'urgent.defaultReason': { en: 'Danger sign reported', ta: 'அபாய அறிகுறி தெரிவிக்கப்பட்டது' },
  'urgent.handled': { en: 'Handled', ta: 'கவனிக்கப்பட்டது' },
  'urgent.markHandled': { en: 'Mark handled', ta: 'கவனித்ததாகக் குறி' },
  'urgent.empty': { en: 'No danger-sign calls', ta: 'அபாய அறிகுறி அழைப்புகள் இல்லை' },
  'urgent.emptyMessage': {
    en: 'When a caller reports a danger sign, the call appears here at once and stays until a staff member marks it handled.',
    ta: 'அபாய அறிகுறி தெரிவிக்கப்பட்டால், அந்த அழைப்பு உடனே இங்கே தோன்றி, பணியாளர் கவனித்ததாகக் குறிக்கும் வரை இருக்கும்.',
  },
  'urgent.dengueTitle': {
    en: 'Possible dengue: staff follow-up',
    ta: 'டெங்கு சந்தேகம்: பணியாளர் தொடர் நடவடிக்கை',
  },
  'urgent.dengueHint': {
    en: 'Fever with two or more dengue-type symptoms (WHO 2009 guide), not a danger sign. Callers are not told this; staff may phone them to suggest a test.',
    ta: 'காய்ச்சலுடன் டெங்கு வகை அறிகுறிகள் இரண்டு அல்லது அதற்கு மேல் (WHO 2009 வழிகாட்டி); இது அபாய அறிகுறி அல்ல. அழைக்கப்பட்டவரிடம் இது சொல்லப்படுவதில்லை; பரிசோதனை செய்யச் சொல்லப் பணியாளர்கள் அவரை அழைக்கலாம்.',
  },
  'urgent.dengueCount': { en: '{count} call(s)', ta: '{count} அழைப்பு(கள்)' },
  'urgent.noDengue': { en: 'No possible dengue calls', ta: 'டெங்கு சந்தேக அழைப்புகள் இல்லை' },
  'urgent.noDengueMessage': {
    en: 'Calls where someone has fever with two or more of: vomiting, rash, body / eye pain or headache, or a warning sign appear here.',
    ta: 'காய்ச்சலுடன் இவற்றில் இரண்டு அல்லது அதற்கு மேல் உள்ள அழைப்புகள் இங்கே தோன்றும்: வாந்தி, தடிப்பு, உடல் / கண் வலி அல்லது தலைவலி, அல்லது எச்சரிக்கை அறிகுறி.',
  },
  'urgent.openReports': {
    en: 'Open all call reports',
    ta: 'எல்லா அழைப்பு அறிக்கைகளையும் திற',
  },

  // Record editor
  'editor.close': { en: 'Close editor', ta: 'திருத்தும் சாளரத்தை மூடு' },
  'editor.saving': { en: 'Saving…', ta: 'சேமிக்கிறது…' },
  'editor.save': { en: 'Save changes', ta: 'மாற்றங்களைச் சேமி' },

  // Advisories
  'adv.eyebrow': { en: 'VERIFIED GUIDANCE', ta: 'சரிபார்த்த வழிகாட்டுதல்' },
  'adv.title': { en: 'Health advisories', ta: 'சுகாதார அறிவிப்புகள்' },
  'adv.descAdmin': {
    en: 'Official disease alerts, entered by staff with a source link and validity dates. If a caller asks about current alerts, Nalam reads only what is active here; with none, it says there is no special alert. It never invents one.',
    ta: 'ஆதார இணைப்பு, செல்லுபடி தேதிகளுடன் பணியாளர்கள் பதிவு செய்யும் அதிகாரப்பூர்வ நோய் எச்சரிக்கைகள். தற்போதைய எச்சரிக்கை பற்றி ஒருவர் கேட்டால், இங்கே நடப்பில் உள்ளதை மட்டுமே நலம் சொல்லும்; எதுவும் இல்லையென்றால் சிறப்பு எச்சரிக்கை எதுவும் இல்லை என்று சொல்லும். ஒருபோதும் தானாக உருவாக்காது.',
  },
  'adv.descOperator': {
    en: 'Only an administrator can manage advisory records. Current guidance remains read-only for operators.',
    ta: 'அறிவிப்புப் பதிவுகளை நிர்வாகி மட்டுமே நிர்வகிக்க முடியும். பணியாளர்களுக்குத் தற்போதைய வழிகாட்டுதல் பார்வைக்கு மட்டும்.',
  },
  'adv.add': { en: '＋ Add an advisory', ta: '＋ அறிவிப்பைச் சேர்' },
  'adv.scope': { en: 'Scope', ta: 'வரம்பு' },
  'scope.district': { en: 'District', ta: 'மாவட்டம்' },
  'scope.ward': { en: 'Ward', ta: 'வார்டு' },
  'scope.pincode': { en: 'Pincode', ta: 'பின்கோடு' },
  'scope.state': { en: 'State', ta: 'மாநிலம்' },
  'adv.scopeValue': { en: 'Exact area key', ta: 'பகுதியின் சரியான பெயர் / எண்' },
  'adv.diseaseEn': { en: 'Disease (English)', ta: 'நோய் (ஆங்கிலம்)' },
  'adv.diseaseTa': { en: 'Disease (Tamil)', ta: 'நோய் (தமிழ்)' },
  'adv.severity': { en: 'Severity', ta: 'தீவிரம்' },
  'severity.info': { en: 'info', ta: 'தகவல்' },
  'severity.watch': { en: 'watch', ta: 'கவனம்' },
  'severity.alert': { en: 'alert', ta: 'எச்சரிக்கை' },
  'adv.keySymptoms': { en: 'Key symptoms (Tamil)', ta: 'முக்கிய அறிகுறிகள் (தமிழ்)' },
  'adv.prevention': {
    en: 'Prevention tips (separate with |)',
    ta: 'தடுப்புக் குறிப்புகள் (| குறியால் பிரிக்கவும்)',
  },
  'adv.issuedOn': { en: 'Issued on', ta: 'வெளியிட்ட தேதி' },
  'adv.validUntil': { en: 'Valid until', ta: 'செல்லுபடி வரை' },
  'adv.sourceUrl': { en: 'Source URL', ta: 'ஆதார URL' },
  'adv.save': { en: 'Save advisory', ta: 'அறிவிப்பைச் சேமி' },
  'adv.tableTitle': { en: 'Active & recent advisories', ta: 'நடப்பு, சமீபத்திய அறிவிப்புகள்' },
  'adv.exactMatching': { en: 'Exact area matching', ta: 'பகுதி சரியாகப் பொருந்த வேண்டும்' },
  'adv.sample': { en: 'Sample', ta: 'மாதிரி' },
  'adv.openSource': { en: 'Open source ↗', ta: 'ஆதாரத்தைத் திற ↗' },
  'adv.readOnly': { en: 'Read only', ta: 'பார்வைக்கு மட்டும்' },
  'adv.empty': { en: 'No active alerts', ta: 'நடப்பு எச்சரிக்கைகள் இல்லை' },
  'adv.emptyMessage': {
    en: 'Nalam will tell callers there is no special alert right now. Add an alert only from an official source, with its link and dates.',
    ta: 'இப்போது சிறப்பு எச்சரிக்கை எதுவும் இல்லை என்று நலம் சொல்லும். அதிகாரப்பூர்வ ஆதாரத்திலிருந்து மட்டுமே, அதன் இணைப்பு மற்றும் தேதிகளுடன், எச்சரிக்கையைச் சேர்க்கவும்.',
  },

  // Surveillance
  'surv.eyebrow': { en: 'WHERE FEVER IS REPORTED', ta: 'காய்ச்சல் பதிவான இடங்கள்' },
  'surv.title': { en: 'Surveillance', ta: 'கண்காணிப்பு' },
  'surv.description': {
    en: 'Every call where the person agreed to the note and named their area appears on this map. Green: no fever in the house. Orange: fever. Red: a danger sign, or fever with symptoms that may be dengue. It shows what callers reported, never a confirmed diagnosis or outbreak.',
    ta: 'குறிப்பெடுக்க ஒப்புக்கொண்டு தங்கள் பகுதியைச் சொன்ன ஒவ்வொரு அழைப்பும் இந்த வரைபடத்தில் வரும். பச்சை: வீட்டில் காய்ச்சல் இல்லை. ஆரஞ்சு: காய்ச்சல். சிவப்பு: அபாய அறிகுறி, அல்லது டெங்குவாக இருக்கக்கூடிய அறிகுறிகளுடன் காய்ச்சல். இது அழைப்பில் சொன்னதை மட்டுமே காட்டுகிறது; உறுதிசெய்யப்பட்ட நோயறிதலோ நோய்ப் பரவலோ அல்ல.',
  },
  'surv.humanReviewOnly': { en: 'Human review only', ta: 'அலுவலர் ஆய்வுக்கு மட்டும்' },
  'surv.loadingMap': { en: 'Loading map…', ta: 'வரைபடம் ஏற்றப்படுகிறது…' },
  'surv.activeSignals': { en: 'ACTIVE SIGNALS', ta: 'நடப்புச் சமிக்ஞைகள்' },
  'surv.areasCovered': { en: 'AREAS COVERED', ta: 'உள்ளடங்கிய பகுதிகள்' },
  'surv.signalsExplain': {
    en: 'Outbreak signals: every hour, areas where fever reports pass both thresholds in Settings over the last 72 hours are listed below for an officer to review.',
    ta: 'நோய்ப் பரவல் சமிக்ஞைகள்: கடந்த 72 மணி நேரத்தில் காய்ச்சல் பதிவுகள் அமைப்புகளில் உள்ள இரண்டு வரம்புகளையும் தாண்டிய பகுதிகள் ஒவ்வொரு மணி நேரமும் கீழே பட்டியலிடப்படும்; அலுவலர் அவற்றை ஆய்வு செய்ய வேண்டும்.',
  },
  'surv.areaSignals': { en: 'Area signals', ta: 'பகுதிச் சமிக்ஞைகள்' },
  'surv.recentFirst': { en: 'Most recent computation first', ta: 'சமீபத்திய கணக்கீடு முதலில்' },
  'surv.noCaseCounts': { en: 'No case counts inferred', ta: 'நோயாளர் எண்ணிக்கை ஊகிக்கப்படவில்லை' },
  'surv.districtView': { en: 'District view', ta: 'மாவட்ட அளவில்' },
  'surv.acknowledge': { en: 'Acknowledge', ta: 'பார்த்ததாகக் குறி' },
  'surv.empty': { en: 'No review signals', ta: 'ஆய்வுச் சமிக்ஞைகள் இல்லை' },
  'surv.emptyMessage': {
    en: 'No area has passed both thresholds (default: at least 5 fever reports and 10% of households reached). With only a few test calls, that is expected.',
    ta: 'எந்தப் பகுதியும் இரண்டு வரம்புகளையும் தாண்டவில்லை (இயல்பு: குறைந்தது 5 காய்ச்சல் பதிவுகள், தொடர்புகொண்ட வீடுகளில் 10%). சில சோதனை அழைப்புகள் மட்டுமே இருந்தால் இது எதிர்பார்த்ததே.',
  },

  // Settings
  'settings.eyebrow': { en: 'WORKSPACE CONTROLS', ta: 'பணியிடக் கட்டுப்பாடுகள்' },
  'settings.title': { en: 'Settings', ta: 'அமைப்புகள்' },
  'settings.description': {
    en: 'Outbreak-signal thresholds (used by the hourly surveillance job), the phone-call time limit and voice. Saved values are shown; unsaved fields show the defaults the server uses.',
    ta: 'நோய்ப் பரவல் சமிக்ஞை வரம்புகள் (ஒவ்வொரு மணி நேரமும் நடக்கும் கண்காணிப்புப் பணி பயன்படுத்துவது), தொலைபேசி அழைப்பின் நேர வரம்பு, குரல். சேமித்த மதிப்புகள் காட்டப்படும்; சேமிக்காத புலங்களில் சர்வர் பயன்படுத்தும் இயல்பு மதிப்புகள் இருக்கும்.',
  },
  'settings.sectionEyebrow': { en: 'SURVEILLANCE & CALLS', ta: 'கண்காணிப்பும் அழைப்புகளும்' },
  'settings.sectionTitle': { en: 'Operating thresholds', ta: 'செயல்பாட்டு வரம்புகள்' },
  'settings.rate': { en: 'Fever rate threshold', ta: 'காய்ச்சல் விகித வரம்பு' },
  'settings.rateHint': { en: 'Example: 0.10 means 10%.', ta: 'எ.கா.: 0.10 என்றால் 10%.' },
  'settings.minimum': { en: 'Minimum fever reports', ta: 'குறைந்தபட்சக் காய்ச்சல் பதிவுகள்' },
  'settings.minimumHint': {
    en: 'Must be reached alongside rate.',
    ta: 'விகிதத்துடன் இதுவும் எட்டப்பட வேண்டும்.',
  },
  'settings.limit': { en: 'Call time limit (seconds)', ta: 'அழைப்பு நேர வரம்பு (விநாடிகள்)' },
  'settings.limitHint': {
    en: 'Phone calls only. The Voice demo has its own limit.',
    ta: 'தொலைபேசி அழைப்புகளுக்கு மட்டும். குரல் டெமோவுக்குத் தனி வரம்பு உண்டு.',
  },
  'settings.voice': { en: 'Phone-call voice', ta: 'தொலைபேசி அழைப்புக் குரல்' },
  'settings.voiceHint': {
    en: 'Phone calls only. The Voice demo does not use this setting.',
    ta: 'தொலைபேசி அழைப்புகளுக்கு மட்டும். குரல் டெமோ இந்த அமைப்பைப் பயன்படுத்தாது.',
  },
  'settings.footer': {
    en: 'Changes require an authenticated workspace in live mode.',
    ta: 'நேரடி நிலையில் மாற்றங்களைச் சேமிக்க உள்நுழைந்த பணியிடம் தேவை.',
  },
  'settings.save': { en: 'Save settings', ta: 'அமைப்புகளைச் சேமி' },
  'settings.policyEyebrow': { en: 'DATA PRACTICE', ta: 'தரவு நடைமுறை' },
  'settings.policyTitle': {
    en: 'Keep health data purposeful',
    ta: 'சுகாதாரத் தரவை நோக்கத்துக்கு மட்டும் பயன்படுத்துங்கள்',
  },
  'settings.policyText': {
    en: 'Do not upload contacts without permission. No call audio is recorded: the transcript and answers are saved only after the person says yes to the note question. Urgent signals need human follow-up. Use the deletion procedure in the privacy guide when a citizen asks for their data to be removed.',
    ta: 'அனுமதி இல்லாமல் தொடர்புகளைப் பதிவேற்ற வேண்டாம். அழைப்பு ஒலி பதிவு செய்யப்படுவதில்லை: குறிப்பெடுக்கும் கேள்விக்கு அவர் "சரி" என்று சொன்ன பிறகே உரையாடல் பதிவும் பதில்களும் சேமிக்கப்படும். அவசரச் சமிக்ஞைகளுக்குப் பணியாளர் தொடர் நடவடிக்கை தேவை. ஒருவர் தன் தரவை நீக்கச் சொன்னால், தனியுரிமை வழிகாட்டியில் உள்ள நீக்கல் நடைமுறையைப் பின்பற்றுங்கள்.',
  },

  // Reports and the Excel file
  'reports.eyebrow': { en: 'REPORTS', ta: 'அறிக்கைகள்' },
  'reports.title': { en: 'Call reports', ta: 'அழைப்பு அறிக்கைகள்' },
  'reports.description': {
    en: 'Every phone call as one row: household, fever, symptoms and emergency. Only calls where the person agreed to the note have household details. "Possible dengue" is for staff only; callers are never told.',
    ta: 'ஒவ்வொரு தொலைபேசி அழைப்பும் ஒரு வரியாக: வீடு, காய்ச்சல், அறிகுறிகள், அவசரம். குறிப்பெடுக்க ஒப்புக்கொண்ட அழைப்புகளில் மட்டுமே வீட்டு விவரங்கள் இருக்கும். "டெங்கு சந்தேகம்" பணியாளர்களுக்கு மட்டுமே; அழைக்கப்பட்டவரிடம் ஒருபோதும் சொல்லப்படாது.',
  },
  'reports.download': { en: '⬇ Download Excel ({count})', ta: '⬇ Excel பதிவிறக்கு ({count})' },
  'reports.sampleTitle': { en: 'SAMPLE data: demo mode', ta: 'மாதிரித் தரவு: டெமோ நிலை' },
  'reports.sampleText': {
    en: 'These four households are fictional, to show the layout and colours. Real calls appear here when the dashboard is connected to the database.',
    ta: 'இந்த நான்கு வீடுகளும் கற்பனையானவை; அமைப்பையும் வண்ணங்களையும் காட்ட மட்டுமே. டாஷ்போர்டு தரவுத்தளத்துடன் இணைந்ததும் உண்மையான அழைப்புகள் இங்கே தோன்றும்.',
  },
  'reports.summaryCalls': { en: 'Phone calls', ta: 'தொலைபேசி அழைப்புகள்' },
  'reports.summaryFever': { en: 'Households with fever', ta: 'காய்ச்சல் உள்ள வீடுகள்' },
  'reports.summaryDanger': { en: 'Danger signs', ta: 'அபாய அறிகுறிகள்' },
  'reports.summaryDengue': {
    en: 'Possible dengue (staff only)',
    ta: 'டெங்கு சந்தேகம் (பணியாளருக்கு மட்டும்)',
  },
  'reports.filterAll': { en: 'All calls', ta: 'எல்லா அழைப்புகளும்' },
  'reports.filterFever': { en: 'Fever', ta: 'காய்ச்சல்' },
  'reports.filterNoFever': { en: 'No fever', ta: 'காய்ச்சல் இல்லை' },
  'reports.filterEmergency': { en: 'Emergency', ta: 'அவசரம்' },
  'reports.filterAria': { en: 'Filter calls', ta: 'அழைப்புகளை வடிகட்டு' },
  'reports.searchPlaceholder': {
    en: 'Search name, area, symptom',
    ta: 'பெயர், பகுதி, அறிகுறி தேடு',
  },
  'reports.searchAria': { en: 'Search reports', ta: 'அறிக்கைகளில் தேடு' },
  'reports.legendFever': { en: 'Fever: yes', ta: 'காய்ச்சல்: உண்டு' },
  'reports.legendNoFever': { en: 'Fever: no', ta: 'காய்ச்சல்: இல்லை' },
  'reports.legendEmergency': {
    en: 'Fever with emergency / emergency',
    ta: 'அவசரத்துடன் காய்ச்சல் / அவசரம்',
  },
  'reports.view': { en: 'View', ta: 'பார்' },
  'reports.hide': { en: 'Hide', ta: 'மறை' },
  'reports.noRecording': {
    en: 'No recording for this call. Only calls to numbers on the recording list are recorded.',
    ta: 'இந்த அழைப்புக்கு ஒலிப்பதிவு இல்லை. பதிவுப் பட்டியலில் உள்ள எண்களுக்கான அழைப்புகள் மட்டுமே பதிவு செய்யப்படுகின்றன.',
  },
  'reports.loadingRecording': { en: 'Loading recording…', ta: 'ஒலிப்பதிவு ஏற்றப்படுகிறது…' },
  'reports.recordingFailed': {
    en: 'The recording could not be loaded. Try again later.',
    ta: 'ஒலிப்பதிவை ஏற்ற முடியவில்லை. பிறகு மீண்டும் முயலுங்கள்.',
  },
  'reports.noMatch': { en: 'No calls match', ta: 'பொருந்தும் அழைப்புகள் இல்லை' },
  'reports.noCalls': { en: 'No phone calls yet', ta: 'இன்னும் தொலைபேசி அழைப்புகள் இல்லை' },
  'reports.noMatchHint': {
    en: 'Change the filter or search to see more calls.',
    ta: 'மேலும் அழைப்புகளைப் பார்க்க வடிகட்டியையோ தேடலையோ மாற்றுங்கள்.',
  },
  'reports.noCallsHint': {
    en: 'After a phone call, its row appears here and in the Excel download.',
    ta: 'ஒரு தொலைபேசி அழைப்புக்குப் பிறகு, அதன் வரி இங்கேயும் Excel பதிவிறக்கத்திலும் தோன்றும்.',
  },
  'reports.sheetName': { en: 'NALAM calls', ta: 'நலம் அழைப்புகள்' },

  // Monitoring row values (table and Excel cells)
  'fever.Yes': { en: 'Yes', ta: 'ஆம்' },
  'fever.No': { en: 'No', ta: 'இல்லை' },
  'fever.Not recorded': { en: 'Not recorded', ta: 'பதிவாகவில்லை' },
  'fever.Declined to share': { en: 'Declined to share', ta: 'சொல்ல மறுத்தார்' },
  'symptom.fever': { en: 'fever', ta: 'காய்ச்சல்' },
  'symptom.cough': { en: 'cough', ta: 'இருமல்' },
  'symptom.breathlessness': { en: 'breathing difficulty', ta: 'மூச்சுத் திணறல்' },
  'symptom.rash': { en: 'rash', ta: 'தடிப்பு' },
  'symptom.joint_pain': { en: 'body / joint pain', ta: 'உடல் / மூட்டு வலி' },
  'symptom.headache': { en: 'headache', ta: 'தலைவலி' },
  'symptom.eye_pain': { en: 'pain behind the eyes', ta: 'கண்ணுக்குப் பின்னால் வலி' },
  'symptom.vomiting': { en: 'vomiting', ta: 'வாந்தி' },
  'symptom.loose_stools': { en: 'loose stools', ta: 'வயிற்றுப்போக்கு' },
  'symptom.bleeding': { en: 'bleeding', ta: 'இரத்தப்போக்கு' },
  'symptom.unusual_sleepiness': {
    en: 'unusual sleepiness',
    ta: 'வழக்கத்துக்கு மாறான தூக்கக் கலக்கம்',
  },
  'monitoring.someone': { en: 'Someone', ta: 'ஒருவர்' },
  'monitoring.unwell': { en: 'unwell', ta: 'உடல்நலக் குறைவு' },
  'monitoring.unnamed': { en: 'Unnamed', ta: 'பெயர் இல்லை' },
  'monitoring.dayOne': { en: '{count} day', ta: '{count} நாள்' },
  'monitoring.dayOther': { en: '{count} days', ta: '{count} நாட்கள்' },
  'monitoring.danger': { en: 'Yes - danger sign', ta: 'ஆம் - அபாய அறிகுறி' },
  'monitoring.dangerWith': {
    en: 'Yes - danger sign: {reasons}',
    ta: 'ஆம் - அபாய அறிகுறி: {reasons}',
  },
  'monitoring.dengue': {
    en: 'Yes - possible dengue (staff only)',
    ta: 'ஆம் - டெங்கு சந்தேகம் (பணியாளருக்கு மட்டும்)',
  },
  'monitoring.no': { en: 'No', ta: 'இல்லை' },
  'sample.household': { en: 'SAMPLE household {n}', ta: 'மாதிரி வீடு {n}' },
  'sample.wife': { en: 'wife', ta: 'மனைவி' },
  'sample.daughter': { en: 'daughter', ta: 'மகள்' },
  'sample.reason': {
    en: 'Child with fever and bleeding gums',
    ta: 'குழந்தைக்குக் காய்ச்சலும் ஈறுகளில் இரத்தக் கசிவும்',
  },

  // Surveillance map
  'map.title': { en: 'Area map', ta: 'பகுதி வரைபடம்' },
  'map.hint': {
    en: 'One circle per area named on a call. Bigger circle, more calls.',
    ta: 'அழைப்பில் சொல்லப்பட்ட ஒவ்வொரு பகுதிக்கும் ஒரு வட்டம். பெரிய வட்டம் என்றால் அதிக அழைப்புகள்.',
  },
  'map.period': { en: 'Period', ta: 'காலம்' },
  'map.last72h': { en: 'Last 72 hours', ta: 'கடந்த 72 மணி நேரம்' },
  'map.last7d': { en: 'Last 7 days', ta: 'கடந்த 7 நாட்கள்' },
  'map.last30d': { en: 'Last 30 days', ta: 'கடந்த 30 நாட்கள்' },
  'map.allCalls': { en: 'All calls', ta: 'எல்லா அழைப்புகளும்' },
  'map.green': { en: 'No fever', ta: 'காய்ச்சல் இல்லை' },
  'map.orange': { en: 'Fever', ta: 'காய்ச்சல்' },
  'map.red': { en: 'Danger sign / possible dengue', ta: 'அபாய அறிகுறி / டெங்கு சந்தேகம்' },
  'map.legendRed': {
    en: 'Danger sign or possible dengue',
    ta: 'அபாய அறிகுறி அல்லது டெங்கு சந்தேகம்',
  },
  'map.tooltipOne': {
    en: '{count} call: {noFever} no fever, {fever} fever, {serious} danger / possible dengue',
    ta: '{count} அழைப்பு: காய்ச்சல் இல்லை {noFever}, காய்ச்சல் {fever}, அபாயம் / டெங்கு சந்தேகம் {serious}',
  },
  'map.tooltipOther': {
    en: '{count} calls: {noFever} no fever, {fever} fever, {serious} danger / possible dengue',
    ta: '{count} அழைப்புகள்: காய்ச்சல் இல்லை {noFever}, காய்ச்சல் {fever}, அபாயம் / டெங்கு சந்தேகம் {serious}',
  },
  'map.aria': {
    en: 'Map of areas reported on calls, coloured by fever status',
    ta: 'அழைப்புகளில் சொல்லப்பட்ட பகுதிகளின் வரைபடம், காய்ச்சல் நிலைக்கு ஏற்ற வண்ணத்தில்',
  },
  'map.empty': { en: 'No areas in this period', ta: 'இந்தக் காலத்தில் பகுதிகள் இல்லை' },
  'map.emptyHint': {
    en: 'When a caller agrees to the note and names their area, it appears here as a circle.',
    ta: 'ஒருவர் குறிப்பெடுக்க ஒப்புக்கொண்டு தன் பகுதியைச் சொன்னால், அது இங்கே ஒரு வட்டமாகத் தோன்றும்.',
  },
  'map.unplaced': {
    en: 'Named on calls but not in the Chennai place list, so not on the map: {areas}.',
    ta: 'அழைப்புகளில் சொல்லப்பட்டவை, ஆனால் சென்னை இடப் பட்டியலில் இல்லாததால் வரைபடத்தில் இல்லை: {areas}.',
  },

  // Hospital directory
  'dir.loading': { en: 'Loading the directory…', ta: 'பட்டியல் ஏற்றப்படுகிறது…' },
  'dir.loadFailed': { en: 'The directory could not be loaded.', ta: 'பட்டியலை ஏற்ற முடியவில்லை.' },
  'dir.migration': {
    en: 'Has the facility directory migration been applied?',
    ta: 'சுகாதார நிலையப் பட்டியலுக்கான migration செயல்படுத்தப்பட்டதா?',
  },
  'dir.eyebrow': { en: 'GOVERNMENT HEALTHCARE', ta: 'அரசு சுகாதார நிலையங்கள்' },
  'dir.title': { en: 'Hospital directory', ta: 'மருத்துவமனை பட்டியல்' },
  'dir.description': {
    en: 'The {count} government health facilities in Chennai that Nalam can suggest, from official sources. When a caller asks where to go, Nalam finds the nearest suitable one from their area and tells them its name, location and distance. The numbers below count facilities of each kind across Chennai, not in one area. Only verified, public facilities with a location are recommended. This list is not exhaustive.',
    ta: 'அதிகாரப்பூர்வ ஆதாரங்களிலிருந்து, நலம் பரிந்துரைக்கக்கூடிய சென்னையின் {count} அரசு சுகாதார நிலையங்கள். எங்கே செல்வது என்று ஒருவர் கேட்டால், அவர் பகுதிக்கு அருகிலுள்ள பொருத்தமான நிலையத்தைக் கண்டறிந்து அதன் பெயர், இடம், தொலைவை நலம் சொல்லும். கீழே உள்ள எண்ணிக்கைகள் சென்னை முழுவதும் உள்ள ஒவ்வொரு வகை நிலையத்தையும் குறிக்கின்றன; ஒரு பகுதியை மட்டும் அல்ல. சரிபார்க்கப்பட்ட, பொதுமக்களுக்குத் திறந்த, இடம் தெரிந்த நிலையங்கள் மட்டுமே பரிந்துரைக்கப்படும். இது முழுமையான பட்டியல் அல்ல.',
  },
  'dir.demoNote': {
    en: '(Demo data; edits are not saved.)',
    ta: '(டெமோ தரவு; மாற்றங்கள் சேமிக்கப்படாது.)',
  },
  'dir.records': { en: 'records', ta: 'பதிவுகள்' },
  'dir.recommendable': {
    en: 'recommendable to callers',
    ta: 'அழைப்பாளர்களுக்குப் பரிந்துரைக்கலாம்',
  },
  'dir.hospitals': { en: 'hospitals', ta: 'மருத்துவமனைகள்' },
  'dir.needReview': { en: 'need review', ta: 'சரிபார்க்க வேண்டியவை' },
  'dir.byCategory': { en: 'By category', ta: 'வகை வாரியாக' },
  'dir.byZone': {
    en: 'By GCC zone (corporation centres)',
    ta: 'GCC மண்டல வாரியாக (மாநகராட்சி மையங்கள்)',
  },
  'dir.map': { en: 'Map', ta: 'வரைபடம்' },
  'dir.mapLegend': {
    en: 'Red: hospitals. Green: health centres. Dashed: approximate location. Faint: not recommended.',
    ta: 'சிவப்பு: மருத்துவமனைகள். பச்சை: சுகாதார நிலையங்கள். புள்ளிக் கோடு: தோராயமான இடம். மங்கலானது: பரிந்துரைக்கப்படாதது.',
  },
  'dir.approximate': { en: ' (approximate location)', ta: ' (தோராயமான இடம்)' },
  'dir.mapAria': {
    en: 'Map of government facilities in Chennai',
    ta: 'சென்னை அரசு சுகாதார நிலையங்களின் வரைபடம்',
  },
  'dir.selected': { en: 'Selected facility', ta: 'தேர்ந்தெடுத்த நிலையம்' },
  'dir.addressUnknown': { en: 'Address unknown', ta: 'முகவரி தெரியவில்லை' },
  'dir.location': { en: 'Location', ta: 'இடம்' },
  'dir.notPlaced': { en: 'not placed', ta: 'குறிக்கப்படவில்லை' },
  'dir.allDay': { en: '24x7', ta: '24x7' },
  'dir.access': { en: 'Access', ta: 'அணுகல்' },
  'dir.sources': { en: 'Sources', ta: 'ஆதாரங்கள்' },
  'dir.verification': { en: 'Verification status', ta: 'சரிபார்ப்பு நிலை' },
  'dir.officialPhone': { en: 'Official phone', ta: 'அதிகாரப்பூர்வ தொலைபேசி' },
  'dir.evidence': {
    en: 'Evidence / note (required to verify)',
    ta: 'ஆதாரம் / குறிப்பு (சரிபார்க்க அவசியம்)',
  },
  'dir.save': { en: 'Save', ta: 'சேமி' },
  'dir.demoSaved': {
    en: 'Updated in this demo only; nothing was saved.',
    ta: 'இந்த டெமோவில் மட்டும் மாற்றப்பட்டது; எதுவும் சேமிக்கப்படவில்லை.',
  },
  'dir.saved': {
    en: 'Saved. The change is in the audit log.',
    ta: 'சேமிக்கப்பட்டது. இந்த மாற்றம் தணிக்கைப் பதிவில் உள்ளது.',
  },
  'dir.adminOnly': {
    en: 'Only administrators can change records.',
    ta: 'நிர்வாகிகள் மட்டுமே பதிவுகளை மாற்ற முடியும்.',
  },
  'dir.search': { en: 'Search', ta: 'தேடு' },
  'dir.searchPlaceholder': {
    en: 'Search name, area or address',
    ta: 'பெயர், பகுதி அல்லது முகவரியைத் தேடு',
  },
  'dir.category': { en: 'Category', ta: 'வகை' },
  'dir.allCategories': { en: 'All categories', ta: 'எல்லா வகைகளும்' },
  'dir.status': { en: 'Status', ta: 'நிலை' },
  'dir.allStatuses': { en: 'All statuses', ta: 'எல்லா நிலைகளும்' },
  'dir.recommendableOnly': { en: 'Recommendable only', ta: 'பரிந்துரைக்கக்கூடியவை மட்டும்' },
  'dir.outsideGcc': { en: 'outside GCC', ta: 'GCC எல்லைக்கு வெளியே' },
  'dir.unknown': { en: 'unknown', ta: 'தெரியவில்லை' },
  'dir.noMatch': {
    en: 'No facility matches these filters.',
    ta: 'இந்த வடிகட்டிகளுக்குப் பொருந்தும் நிலையம் இல்லை.',
  },
  'dir.candidates': {
    en: 'Unverified additions from external search',
    ta: 'வெளித் தேடலில் கிடைத்த, சரிபார்க்கப்படாத இடங்கள்',
  },
  'dir.candidatesHint': {
    en: 'Never shown to callers. Add a verified facility to the directory only with an official source.',
    ta: 'அழைப்பாளர்களுக்கு ஒருபோதும் காட்டப்படாது. அதிகாரப்பூர்வ ஆதாரம் இருந்தால் மட்டுமே சரிபார்த்த நிலையத்தைப் பட்டியலில் சேர்க்கவும்.',
  },
  'dir.duplicate': { en: 'Duplicate', ta: 'நகல்' },
  'dir.notGovernment': { en: 'Not government', ta: 'அரசு நிலையம் அல்ல' },
  'dir.noCandidates': { en: 'No pending candidates.', ta: 'நிலுவையில் எதுவும் இல்லை.' },
  'facility.A': { en: 'Major government hospital', ta: 'முக்கிய அரசு மருத்துவமனை' },
  'facility.B': { en: 'Medical college hospital', ta: 'மருத்துவக் கல்லூரி மருத்துவமனை' },
  'facility.C': { en: 'Peripheral hospital', ta: 'புறநகர் மருத்துவமனை' },
  'facility.D': { en: 'Maternity hospital', ta: 'மகப்பேறு மருத்துவமனை' },
  'facility.E': { en: "Children's hospital", ta: 'குழந்தைகள் மருத்துவமனை' },
  'facility.F': { en: 'Specialty hospital', ta: 'சிறப்பு மருத்துவமனை' },
  'facility.G': { en: 'UCHC', ta: 'நகர்ப்புற சமுதாய சுகாதார நிலையம் (UCHC)' },
  'facility.H': { en: 'UPHC', ta: 'நகர்ப்புற ஆரம்ப சுகாதார நிலையம் (UPHC)' },
  'facility.I': {
    en: 'Other primary (restricted)',
    ta: 'பிற ஆரம்ப நிலையம் (அணுகல் வரம்புக்குட்பட்டது)',
  },
  'facility.X': {
    en: 'Central govt (restricted)',
    ta: 'மத்திய அரசு (அணுகல் வரம்புக்குட்பட்டது)',
  },
  'verification.verified_official': {
    en: 'Verified (official source)',
    ta: 'சரிபார்க்கப்பட்டது (அதிகாரப்பூர்வ ஆதாரம்)',
  },
  'verification.verified_official_multiple': {
    en: 'Verified (several official sources)',
    ta: 'சரிபார்க்கப்பட்டது (பல அதிகாரப்பூர்வ ஆதாரங்கள்)',
  },
  'verification.ownership_secondary': {
    en: 'Ownership not officially confirmed',
    ta: 'உரிமை அதிகாரப்பூர்வமாக உறுதிசெய்யப்படவில்லை',
  },
  'verification.needs_review': { en: 'Needs review', ta: 'சரிபார்க்க வேண்டும்' },
  'verification.closed_or_moved': { en: 'Closed or moved', ta: 'மூடப்பட்டது / இடம் மாறியது' },

  // Browser voice demo
  'voice.eyebrow': { en: 'BROWSER DEMO', ta: 'உலாவி டெமோ' },
  'voice.title': { en: 'Voice demo', ta: 'குரல் டெமோ' },
  'voice.intro': {
    en: 'Talk to NALAM in Tamil through your microphone. No phone call is placed.',
    ta: 'உங்கள் மைக்ரோஃபோன் வழியாக நலத்துடன் தமிழில் பேசுங்கள். தொலைபேசி அழைப்பு எதுவும் செய்யப்படாது.',
  },
  'voice.phase.idle': { en: 'Ready', ta: 'தயார்' },
  'voice.phase.requesting_mic': {
    en: 'Waiting for microphone',
    ta: 'மைக்ரோஃபோனுக்குக் காத்திருக்கிறது',
  },
  'voice.phase.connecting': { en: 'Connecting', ta: 'இணைக்கிறது' },
  'voice.phase.listening': { en: 'Listening', ta: 'கேட்கிறது' },
  'voice.phase.thinking': { en: 'Thinking', ta: 'யோசிக்கிறது' },
  'voice.phase.speaking': { en: 'NALAM speaking', ta: 'நலம் பேசுகிறது' },
  'voice.phase.ending': { en: 'Ending', ta: 'முடிக்கிறது' },
  'voice.phase.ended': { en: 'Ended', ta: 'முடிந்தது' },
  'voice.phase.error': { en: 'Error', ta: 'பிழை' },
  'voice.muted': { en: 'Muted', ta: 'மைக் அணைப்பில்' },
  'voice.result.green': {
    en: 'Green: no health problem reported',
    ta: 'பச்சை: உடல்நலப் பிரச்சினை எதுவும் தெரிவிக்கப்படவில்லை',
  },
  'voice.result.follow_up': {
    en: 'Follow-up: a health problem was reported',
    ta: 'தொடர் கவனிப்பு: உடல்நலப் பிரச்சினை தெரிவிக்கப்பட்டது',
  },
  'voice.result.see_doctor_today': {
    en: 'See a doctor today',
    ta: 'இன்றே மருத்துவரைப் பார்க்க வேண்டும்',
  },
  'voice.result.urgent': {
    en: 'Urgent: danger sign reported',
    ta: 'அவசரம்: அபாய அறிகுறி தெரிவிக்கப்பட்டது',
  },
  'voice.micDenied': {
    en: 'Microphone permission was denied. Allow microphone access for this site, then try again.',
    ta: 'மைக்ரோஃபோன் அனுமதி மறுக்கப்பட்டது. இந்தத் தளத்துக்கு மைக்ரோஃபோன் அனுமதி தந்து மீண்டும் முயலுங்கள்.',
  },
  'voice.micMissing': { en: 'No microphone was found.', ta: 'மைக்ரோஃபோன் எதுவும் கிடைக்கவில்லை.' },
  'voice.micBusy': {
    en: 'The microphone is in use by another application.',
    ta: 'மைக்ரோஃபோனை வேறொரு செயலி பயன்படுத்துகிறது.',
  },
  'voice.startFailed': {
    en: 'The voice session could not start.',
    ta: 'குரல் அமர்வைத் தொடங்க முடியவில்லை.',
  },
  'voice.signIn': {
    en: 'Sign in to use the voice demo.',
    ta: 'குரல் டெமோவைப் பயன்படுத்த உள்நுழையுங்கள்.',
  },
  'voice.unreadable': {
    en: 'The voice server sent an unreadable message.',
    ta: 'குரல் சர்வர் படிக்க முடியாத செய்தியை அனுப்பியது.',
  },
  'voice.sessionFailed': { en: 'The voice session failed.', ta: 'குரல் அமர்வு தோல்வியடைந்தது.' },
  'voice.connectionLost': {
    en: 'The connection to the voice server was lost.',
    ta: 'குரல் சர்வருடனான இணைப்பு துண்டிக்கப்பட்டது.',
  },
  'voice.unreachable': {
    en: 'Cannot reach the voice server at {url}. Start it with npm run web-voice:server.',
    ta: '{url} இல் உள்ள குரல் சர்வரை அடைய முடியவில்லை. npm run web-voice:server மூலம் அதைத் தொடங்குங்கள்.',
  },
  'voice.noGeolocation': {
    en: 'This browser cannot share a location.',
    ta: 'இந்த உலாவியால் இருப்பிடத்தைப் பகிர முடியாது.',
  },
  'voice.locationAsked': {
    en: 'NALAM asked for your location. Allow it in the browser prompt, or block it to answer with an area name.',
    ta: 'நலம் உங்கள் இருப்பிடத்தைக் கேட்டது. உலாவி கேட்கும்போது அனுமதியுங்கள்; அல்லது தடுத்துவிட்டுப் பகுதியின் பெயரைச் சொல்லுங்கள்.',
  },
  'voice.locationShared': {
    en: 'Location shared for this search only.',
    ta: 'இந்தத் தேடலுக்கு மட்டும் இருப்பிடம் பகிரப்பட்டது.',
  },
  'voice.locationDenied': { en: 'Location not shared.', ta: 'இருப்பிடம் பகிரப்படவில்லை.' },
  'voice.defaultUrgent': {
    en: 'A danger sign was reported.',
    ta: 'அபாய அறிகுறி தெரிவிக்கப்பட்டது.',
  },
  'voice.dangerReported': {
    en: 'Danger sign reported: {reason}',
    ta: 'அபாய அறிகுறி தெரிவிக்கப்பட்டது: {reason}',
  },
  'voice.call108': {
    en: 'Call 108 for an ambulance. This demo does not notify anyone.',
    ta: 'ஆம்புலன்ஸுக்கு 108-ஐ அழையுங்கள். இந்த டெமோ யாருக்கும் தகவல் அனுப்பாது.',
  },
  'voice.beforeStart': { en: 'Before you start', ta: 'தொடங்கும் முன்' },
  'voice.costText': {
    en: 'Your microphone audio is sent to this server’s voice service (Google Gemini Live by default, or Deepgram), and usage is billed to the server’s account. Audio is not stored by NALAM. Text is saved only after you agree aloud, and only if the server has a database; a conversation in another language is saved translated into Tamil, with the original words kept. If you ask for a nearby hospital, only the area name you say (or your location, if you allow it) is used for the search. Use made-up details. This is not medical advice and no one is alerted. In an emergency call 108.',
    ta: 'உங்கள் மைக்ரோஃபோன் ஒலி இந்த சர்வரின் குரல் சேவைக்கு (இயல்பாக Google Gemini Live, அல்லது Deepgram) அனுப்பப்படும்; அதன் கட்டணம் சர்வரின் கணக்கில் சேரும். நலம் ஒலியைச் சேமிப்பதில்லை. நீங்கள் வாய்மொழியாக ஒப்புக்கொண்ட பிறகே, அதுவும் சர்வரில் தரவுத்தளம் இருந்தால் மட்டுமே, உரை சேமிக்கப்படும்; வேறு மொழியில் நடந்த உரையாடல் தமிழில் மொழிபெயர்த்துச் சேமிக்கப்படும், மூல வார்த்தைகளும் வைக்கப்படும். அருகிலுள்ள மருத்துவமனையைக் கேட்டால், நீங்கள் சொல்லும் பகுதிப் பெயர் மட்டுமே (அல்லது நீங்கள் அனுமதித்தால் உங்கள் இருப்பிடம்) தேடலுக்குப் பயன்படும். கற்பனையான விவரங்களைப் பயன்படுத்துங்கள். இது மருத்துவ ஆலோசனை அல்ல; யாருக்கும் தகவல் அனுப்பப்படாது. அவசரத்தில் 108-ஐ அழையுங்கள்.',
  },
  'voice.accept': {
    en: 'I understand and want to start a voice session.',
    ta: 'புரிந்துகொண்டேன்; குரல் அமர்வைத் தொடங்க விரும்புகிறேன்.',
  },
  'voice.recordOption': {
    en: 'Record this conversation (your voice and NALAM’s). The file stays on this computer; it is not uploaded.',
    ta: 'இந்த உரையாடலைப் பதிவு செய் (உங்கள் குரலும் நலத்தின் குரலும்). கோப்பு இந்தக் கணினியிலேயே இருக்கும்; பதிவேற்றப்படாது.',
  },
  'voice.start': { en: 'Start conversation', ta: 'உரையாடலைத் தொடங்கு' },
  'voice.mute': { en: 'Mute', ta: 'மைக்கை அணை' },
  'voice.unmute': { en: 'Unmute', ta: 'மைக்கை இயக்கு' },
  'voice.end': { en: 'End call', ta: 'அழைப்பை முடி' },
  'voice.recordingNow': {
    en: '● Recording this conversation on this computer.',
    ta: '● இந்த உரையாடல் இந்தக் கணினியில் பதிவாகிறது.',
  },
  'voice.savingOn': {
    en: 'Saving: on (you agreed).',
    ta: 'சேமிப்பு: இயக்கத்தில் (நீங்கள் ஒப்புக்கொண்டீர்கள்).',
  },
  'voice.savingOff': {
    en: 'Saving: off until you agree.',
    ta: 'சேமிப்பு: நீங்கள் ஒப்புக்கொள்ளும் வரை இல்லை.',
  },
  'voice.noDatabase': {
    en: 'This server has no database: nothing is saved.',
    ta: 'இந்த சர்வரில் தரவுத்தளம் இல்லை: எதுவும் சேமிக்கப்படாது.',
  },
  'voice.surveyResult': { en: 'Survey result: {label}', ta: 'கணக்கெடுப்பு முடிவு: {label}' },
  'voice.provider': { en: 'Voice: {provider}', ta: 'குரல்: {provider}' },
  'voice.facilities': {
    en: 'Verified government facilities',
    ta: 'சரிபார்க்கப்பட்ட அரசு சுகாதார நிலையங்கள்',
  },
  'voice.facilitiesNear': {
    en: 'Verified government facilities near {origin}',
    ta: '{origin} அருகில் உள்ள சரிபார்க்கப்பட்ட அரசு சுகாதார நிலையங்கள்',
  },
  'voice.noDistance': { en: 'distance not available', ta: 'தொலைவு தெரியவில்லை' },
  'voice.distance': { en: '{km} km (straight line)', ta: '{km} கி.மீ. (நேர்க்கோட்டில்)' },
  'voice.distanceAbout': {
    en: 'about {km} km (straight line)',
    ta: 'சுமார் {km} கி.மீ. (நேர்க்கோட்டில்)',
  },
  'voice.drive': { en: '{minutes} min by road', ta: 'சாலை வழியாக {minutes} நிமிடம்' },
  'voice.phone': { en: 'Phone: {phone}', ta: 'தொலைபேசி: {phone}' },
  'voice.directions': { en: 'Directions in Google Maps', ta: 'Google Maps-இல் வழி' },
  'voice.facilitiesNote': {
    en: 'From the official directory; it may not include every facility. Distances are approximate.',
    ta: 'அதிகாரப்பூர்வ பட்டியலிலிருந்து; எல்லா நிலையங்களும் இதில் இல்லாமல் இருக்கலாம். தொலைவுகள் தோராயமானவை.',
  },
  'voice.inTamil': { en: 'In Tamil: {text}', ta: 'தமிழில்: {text}' },
  'voice.emptyHint': {
    en: 'Start the conversation and wait for the greeting.',
    ta: 'உரையாடலைத் தொடங்கி, வணக்கத்துக்குக் காத்திருங்கள்.',
  },

  // Local Gemini voice test (developer page, hidden by default)
  'vtest.eyebrow': { en: 'LOCAL DEVELOPMENT', ta: 'உள்ளூர் மேம்பாடு' },
  'vtest.title': { en: 'Voice test', ta: 'குரல் சோதனை' },
  'vtest.intro': {
    en: 'Talk to NALAM through your microphone and hear Gemini Live respond. This never uses Twilio.',
    ta: 'மைக்ரோஃபோன் வழியாக நலத்துடன் பேசி, Gemini Live-இன் பதிலைக் கேளுங்கள். இது ஒருபோதும் Twilio-வைப் பயன்படுத்தாது.',
  },
  'vtest.sessionTitle': { en: 'Browser voice conversation', ta: 'உலாவிக் குரல் உரையாடல்' },
  'vtest.state.checking': { en: 'Checking…', ta: 'சரிபார்க்கிறது…' },
  'vtest.state.offline': { en: 'Not ready', ta: 'தயாராக இல்லை' },
  'vtest.state.ready': { en: 'Ready', ta: 'தயார்' },
  'vtest.state.connecting': { en: 'Connecting', ta: 'இணைக்கிறது' },
  'vtest.state.listening': { en: 'Listening', ta: 'கேட்கிறது' },
  'vtest.state.speaking': { en: 'AI speaking', ta: 'AI பேசுகிறது' },
  'vtest.state.stopping': { en: 'Stopping', ta: 'நிறுத்துகிறது' },
  'vtest.state.stopped': { en: 'Stopped', ta: 'நிறுத்தப்பட்டது' },
  'vtest.state.error': { en: 'Error', ta: 'பிழை' },
  'vtest.checking': {
    en: 'Checking the local voice-test server…',
    ta: 'உள்ளூர் குரல் சோதனை சர்வர் சரிபார்க்கப்படுகிறது…',
  },
  'vtest.ready': {
    en: 'Local backend is running and a server-side Gemini credential is configured. Google will verify it when you connect.',
    ta: 'உள்ளூர் backend இயங்குகிறது; சர்வர் பக்க Gemini credential அமைக்கப்பட்டுள்ளது. இணைக்கும்போது Google அதைச் சரிபார்க்கும்.',
  },
  'vtest.missingKey': {
    en: 'Gemini API key is missing. Add it to the server-side Supabase functions env file.',
    ta: 'Gemini API key இல்லை. சர்வர் பக்க Supabase functions env கோப்பில் அதைச் சேர்க்கவும்.',
  },
  'vtest.badKey': {
    en: 'Gemini API credential is missing or malformed. Check the server-side env file; credentials are checked by Google when connecting.',
    ta: 'Gemini API credential இல்லை அல்லது தவறான வடிவில் உள்ளது. சர்வர் பக்க env கோப்பைச் சரிபாருங்கள்; இணைக்கும்போது Google அதைச் சரிபார்க்கும்.',
  },
  'vtest.notRunning': {
    en: 'Local voice-test server is not running. Start it with npm run voice:test:server.',
    ta: 'உள்ளூர் குரல் சோதனை சர்வர் இயங்கவில்லை. npm run voice:test:server மூலம் தொடங்குங்கள்.',
  },
  'vtest.noStreaming': {
    en: 'This browser does not support microphone streaming. Use current Chrome or Edge.',
    ta: 'இந்த உலாவி மைக்ரோஃபோன் ஒலியை அனுப்புவதை ஆதரிக்கவில்லை. சமீபத்திய Chrome அல்லது Edge-ஐப் பயன்படுத்துங்கள்.',
  },
  'vtest.no16k': {
    en: 'The browser could not provide the 16 kHz PCM input Gemini Live requires. Use current Chrome or Edge.',
    ta: 'Gemini Live-க்குத் தேவையான 16 kHz PCM உள்ளீட்டை உலாவியால் தர முடியவில்லை. சமீபத்திய Chrome அல்லது Edge-ஐப் பயன்படுத்துங்கள்.',
  },
  'vtest.invalidResponse': {
    en: 'The local backend returned an invalid response.',
    ta: 'உள்ளூர் backend தவறான பதிலை அனுப்பியது.',
  },
  'vtest.playFailed': { en: 'Could not play Gemini audio.', ta: 'Gemini ஒலியை இயக்க முடியவில்லை.' },
  'vtest.toolActivity': {
    en: 'Local test tool activity.',
    ta: 'உள்ளூர் சோதனைக் கருவிச் செயல்பாடு.',
  },
  'vtest.sessionFailed': {
    en: 'Gemini Live session failed.',
    ta: 'Gemini Live அமர்வு தோல்வியடைந்தது.',
  },
  'vtest.limitReached': {
    en: 'The four-minute local test limit was reached.',
    ta: 'உள்ளூர் சோதனையின் நான்கு நிமிட வரம்பு முடிந்தது.',
  },
  'vtest.cannotConnect': {
    en: 'Cannot connect to the local voice-test backend. Check that it is running on port 8787.',
    ta: 'உள்ளூர் குரல் சோதனை backend-உடன் இணைக்க முடியவில்லை. அது port 8787-இல் இயங்குகிறதா என்று பாருங்கள்.',
  },
  'vtest.micDenied': {
    en: 'Microphone permission was denied. Allow microphone access for localhost in your browser settings, then try again.',
    ta: 'மைக்ரோஃபோன் அனுமதி மறுக்கப்பட்டது. உலாவி அமைப்புகளில் localhost-க்கு மைக்ரோஃபோன் அனுமதி தந்து மீண்டும் முயலுங்கள்.',
  },
  'vtest.micMissing': {
    en: 'No microphone was found. Connect a microphone and try again.',
    ta: 'மைக்ரோஃபோன் எதுவும் கிடைக்கவில்லை. மைக்ரோஃபோனை இணைத்து மீண்டும் முயலுங்கள்.',
  },
  'vtest.micBusy': {
    en: 'The microphone is unavailable or already in use by another application.',
    ta: 'மைக்ரோஃபோன் கிடைக்கவில்லை, அல்லது வேறொரு செயலி பயன்படுத்துகிறது.',
  },
  'vtest.micFailed': {
    en: 'Could not start the microphone.',
    ta: 'மைக்ரோஃபோனைத் தொடங்க முடியவில்லை.',
  },
  'vtest.model': { en: 'Model:', ta: 'மாடல்:' },
  'vtest.usageTitle': { en: 'Gemini usage and privacy', ta: 'Gemini பயன்பாடும் தனியுரிமையும்' },
  'vtest.usageCost': {
    en: 'Starting sends live microphone audio to Google Gemini. Google currently lists a free tier for this model, but your account quota and billing status are not visible here. If paid standard usage applies, its listed audio rates are $0.005/min input and $0.018/min output; actual cost varies with audio and conversation context. This test stops after four minutes.',
    ta: 'தொடங்கினால் மைக்ரோஃபோன் ஒலி நேரடியாக Google Gemini-க்கு அனுப்பப்படும். இந்த மாடலுக்கு Google தற்போது இலவச அடுக்கைக் குறிப்பிடுகிறது; ஆனால் உங்கள் கணக்கின் வரம்பும் கட்டண நிலையும் இங்கே தெரியாது. கட்டணப் பயன்பாடு பொருந்தினால், பட்டியலிட்ட ஒலிக் கட்டணம் உள்ளீட்டுக்கு நிமிடத்துக்கு $0.005, வெளியீட்டுக்கு நிமிடத்துக்கு $0.018; உண்மையான செலவு ஒலியையும் உரையாடலையும் பொறுத்து மாறும். இந்தச் சோதனை நான்கு நிமிடங்களில் நின்றுவிடும்.',
  },
  'vtest.usagePrivacy': {
    en: 'NALAM does not save this test’s audio, transcript, or symptom answers. Advisory and facility lookups are unavailable; tool responses are local simulations. Avoid sharing real patient information.',
    ta: 'இந்தச் சோதனையின் ஒலி, உரையாடல் பதிவு, அறிகுறிப் பதில்கள் எதையும் நலம் சேமிப்பதில்லை. அறிவிப்பு, சுகாதார நிலையத் தேடல்கள் இதில் இல்லை; கருவிப் பதில்கள் உள்ளூர் மாதிரிகள் மட்டுமே. உண்மையான நோயாளர் தகவலைப் பகிர வேண்டாம்.',
  },
  'vtest.accept': {
    en: 'I understand that microphone audio is sent to Google and may incur Gemini API charges.',
    ta: 'மைக்ரோஃபோன் ஒலி Google-க்கு அனுப்பப்படும் என்பதையும், Gemini API கட்டணம் வரக்கூடும் என்பதையும் புரிந்துகொண்டேன்.',
  },
  'vtest.start': { en: '▶  Start Voice Test', ta: '▶  குரல் சோதனையைத் தொடங்கு' },
  'vtest.stop': { en: '■  Stop session', ta: '■  அமர்வை நிறுத்து' },
  'vtest.transcriptNote': { en: 'When Gemini provides it', ta: 'Gemini தரும்போது' },
  'vtest.emptyHint': {
    en: 'Start the voice test. Audio is streamed directly to Gemini Live.',
    ta: 'குரல் சோதனையைத் தொடங்குங்கள். ஒலி நேரடியாக Gemini Live-க்கு அனுப்பப்படும்.',
  },
  'vtest.footnote': {
    en: 'Local tools do not create calls, records, symptom reports, or urgent notifications. For a real emergency, contact local emergency services directly.',
    ta: 'உள்ளூர் கருவிகள் அழைப்புகள், பதிவுகள், அறிகுறி அறிக்கைகள், அவசர அறிவிப்புகள் எதையும் உருவாக்காது. உண்மையான அவசரத்தில், உள்ளூர் அவசர சேவைகளை நேரடியாகத் தொடர்புகொள்ளுங்கள்.',
  },
} as const satisfies Record<string, Entry>;

export type MessageKey = keyof typeof messages;
export type Vars = Record<string, string | number>;
export type Translate = (key: MessageKey, vars?: Vars) => string;

/** Fills {name} placeholders; a placeholder without a value is left visible, never dropped. */
export function translate(lang: Lang, key: MessageKey, vars?: Vars): string {
  const template: string = messages[key][lang];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

export function isMessageKey(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(messages, key);
}

/** A translated label for a stored value (status, outcome...), or the value made readable. */
export function valueLabel(t: Translate, prefix: string, value: string): string {
  const key = `${prefix}.${value}`;
  return isMessageKey(key) ? t(key) : value.replaceAll('_', ' ');
}

/**
 * A message kept in state: a key (shown in whatever language is selected when it renders) or
 * raw text from a server or database, which is shown as it is.
 */
export type Text = { key: MessageKey; vars?: Vars } | { raw: string };

export const msg = (key: MessageKey, vars?: Vars): Text => ({ key, vars });
export const raw = (text: string): Text => ({ raw: text });

/** Renders one message, or several joined into one sentence-separated line. */
export function render(t: Translate, text: Text | Text[]): string {
  if (Array.isArray(text)) return text.map((part) => render(t, part)).join(' ');
  return 'raw' in text ? text.raw : t(text.key, text.vars);
}

export const translator =
  (lang: Lang): Translate =>
  (key, vars) =>
    translate(lang, key, vars);

/** Date and time as staff read it: "2 Dec 2026, 12:00 pm" or the Tamil month names. */
export function formatDateTime(iso: string, lang: Lang): string {
  return new Date(iso).toLocaleString(lang === 'ta' ? 'ta-IN' : 'en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
