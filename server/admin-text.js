// Hindi and Marathi for the text the server builds for agency screens. English is the key, as on
// the client (web/src/screens/agency/i18n). tx('...', vars) uses the admin's language for this
// request (reqLang(), server/admin-lang.js); outside an admin request it returns the English,
// byte for byte. Never pass a value the client uses as a key (status, tab, decision codes).
import { reqLang } from './admin-lang.js';

const S = {
  // ---- languages and where callers came from
  Hindi: { hi: 'हिंदी', mr: 'हिंदी' },
  Marathi: { hi: 'मराठी', mr: 'मराठी' },
  English: { hi: 'अंग्रेज़ी', mr: 'इंग्रजी' },
  'Worker referrals': { hi: 'कामगारों के रेफ़रल', mr: 'कामगारांचे रेफरल' },
  'WhatsApp groups': { hi: 'WhatsApp ग्रुप', mr: 'WhatsApp ग्रुप' },
  'Missed calls': { hi: 'मिस्ड कॉल', mr: 'मिस्ड कॉल' },
  'Job portals': { hi: 'जॉब पोर्टल', mr: 'जॉब पोर्टल' },
  'Kaamyab leads': { hi: 'Kaamyab लीड्स', mr: 'Kaamyab लीड्स' },
  'Called the line': { hi: 'लाइन पर कॉल किया', mr: 'लाइनवर कॉल केला' },
  'Your own pool': { hi: 'आपके पुराने कॉल करने वाले', mr: 'तुमचे जुने कॉल करणारे' },
  'Job link': { hi: 'नौकरी की लिंक', mr: 'नोकरीची लिंक' },
  'Asked for a call': { hi: 'कॉल माँगा', mr: 'कॉल मागितला' },
  Referrals: { hi: 'रेफ़रल', mr: 'रेफरल' },
  WhatsApp: { hi: 'WhatsApp', mr: 'WhatsApp' },
  'Direct calls': { hi: 'सीधे कॉल', mr: 'थेट कॉल' },
  'Own pool': { hi: 'पुराने कॉल करने वाले', mr: 'जुने कॉल करणारे' },
  'Call me': { hi: 'मुझे कॉल करें', mr: 'मला कॉल करा' },
  'Direct call': { hi: 'सीधा कॉल', mr: 'थेट कॉल' },
  'Poster or banner': { hi: 'पोस्टर या बैनर', mr: 'पोस्टर किंवा बॅनर' },
  'Friend or relative': { hi: 'दोस्त या रिश्तेदार', mr: 'मित्र किंवा नातेवाईक' },
  'Job portal or app': { hi: 'जॉब पोर्टल या ऐप', mr: 'जॉब पोर्टल किंवा ॲप' },
  'Facebook or Instagram': { hi: 'Facebook या Instagram', mr: 'Facebook किंवा Instagram' },
  Newspaper: { hi: 'अखबार', mr: 'वर्तमानपत्र' },
  'Agency office': { hi: 'एजेंसी ऑफिस', mr: 'एजन्सी ऑफिस' },
  'Somewhere else': { hi: 'कहीं और', mr: 'दुसरीकडे' },
  'Not known': { hi: 'पता नहीं', mr: 'माहीत नाही' },
  Referral: { hi: 'रेफ़रल', mr: 'रेफरल' },
  'Missed call': { hi: 'मिस्ड कॉल', mr: 'मिस्ड कॉल' },
  'Job portal': { hi: 'जॉब पोर्टल', mr: 'जॉब पोर्टल' },
  'Kaamyab lead': { hi: 'Kaamyab लीड', mr: 'Kaamyab लीड' },
  'Called the hiring line': { hi: 'हायरिंग लाइन पर कॉल किया', mr: 'हायरिंग लाइनवर कॉल केला' },
  Worker: { hi: 'कामगार', mr: 'कामगार' },
  Warehouse: { hi: 'वेयरहाउस', mr: 'वेअरहाउस' },
  'Apna listing': { hi: 'Apna लिस्टिंग', mr: 'Apna लिस्टिंग' },
  'Job Hai listing': { hi: 'Job Hai लिस्टिंग', mr: 'Job Hai लिस्टिंग' },

  // ---- pay and must-have labels
  '{pay} a day': { hi: '{pay} रोज़', mr: '{pay} दिवसाला' },
  '{pay} a month': { hi: '{pay} महीना', mr: '{pay} महिना' },
  'Age {min} to {max}': { hi: 'उम्र {min} से {max}', mr: 'वय {min} ते {max}' },
  'Age {min}+': { hi: 'उम्र {min}+', mr: 'वय {min}+' },
  'Night duty': { hi: 'रात की ड्यूटी', mr: 'रात्रपाळी' },
  'Shift timing': { hi: 'शिफ्ट का समय', mr: 'शिफ्टची वेळ' },
  'Within {km} km of {area}': { hi: '{area} से {km} km के अंदर', mr: '{area} पासून {km} km च्या आत' },
  Aadhaar: { hi: 'आधार', mr: 'आधार' },
  'Not answered': { hi: 'जवाब नहीं दिया', mr: 'उत्तर दिलं नाही' },
  'You picked {n} workers from the Kaamyab network and have {left} contacts left. Buy more contacts on the Plan page.': { hi: 'आपने Kaamyab नेटवर्क से {n} कामगार चुने हैं और आपके पास {left} कॉन्टैक्ट बचे हैं। प्लान पेज पर और कॉन्टैक्ट खरीदें।', mr: 'तुम्ही Kaamyab नेटवर्कमधून {n} कामगार निवडले आहेत आणि तुमच्याकडे {left} कॉन्टॅक्ट शिल्लक आहेत. प्लॅन पेजवर आणखी कॉन्टॅक्ट विकत घ्या.' },
  'Calling workers from the Kaamyab network needs contacts. Buy a contacts plan on the Plan page.': { hi: 'Kaamyab नेटवर्क के कामगारों को कॉल करने के लिए कॉन्टैक्ट चाहिए। प्लान पेज पर कॉन्टैक्ट प्लान खरीदें।', mr: 'Kaamyab नेटवर्कमधील कामगारांना कॉल करण्यासाठी कॉन्टॅक्ट लागतात. प्लॅन पेजवर कॉन्टॅक्ट प्लॅन विकत घ्या.' },
  '{n} years': { hi: '{n} साल', mr: '{n} वर्षं' },
  'From their last call': { hi: 'उनकी पिछली कॉल से', mr: 'त्यांच्या मागच्या कॉलमधून' },
  '{km} km away': { hi: '{km} किमी दूर', mr: '{km} किमी दूर' },

  // ---- warnings when callers keep failing a must-have
  '{failed} of {of} callers live too far': { hi: '{of} में से {failed} कॉल करने वाले बहुत दूर रहते हैं', mr: '{of} पैकी {failed} कॉल करणारे खूप लांब राहतात' },
  '{failed} of {of} callers cannot do the shift': { hi: '{of} में से {failed} कॉल करने वाले यह शिफ्ट नहीं कर सकते', mr: '{of} पैकी {failed} कॉल करणारे ही शिफ्ट करू शकत नाहीत' },
  '{failed} of {of} callers have no Aadhaar': { hi: '{of} में से {failed} कॉल करने वालों के पास आधार नहीं है', mr: '{of} पैकी {failed} कॉल करणाऱ्यांकडे आधार नाही' },
  '{failed} of {of} callers are outside the age range': { hi: '{of} में से {failed} कॉल करने वाले उम्र की सीमा से बाहर हैं', mr: '{of} पैकी {failed} कॉल करणारे वयोमर्यादेबाहेर आहेत' },
  '{failed} of {of} callers are not free on the dates': { hi: '{of} में से {failed} कॉल करने वाले उन तारीखों पर खाली नहीं हैं', mr: '{of} पैकी {failed} कॉल करणारे त्या तारखांना मोकळे नाहीत' },
  '{failed} of {of} callers cannot read': { hi: '{of} में से {failed} कॉल करने वाले पढ़ नहीं सकते', mr: '{of} पैकी {failed} कॉल करणारे वाचू शकत नाहीत' },
  '{failed} of {of} callers refuse police verification': { hi: '{of} में से {failed} कॉल करने वाले पुलिस वेरिफ़िकेशन से मना करते हैं', mr: '{of} पैकी {failed} कॉल करणारे पोलीस पडताळणीला नकार देतात' },
  '{failed} of {of} callers failed {must}': { hi: '{of} में से {failed} कॉल करने वाले {must} में फेल हुए', mr: '{of} पैकी {failed} कॉल करणारे {must} मध्ये नापास झाले' },

  // ---- Today: needs you
  'Call back {name}': { hi: '{name} को वापस कॉल करें', mr: '{name} यांना परत कॉल करा' },
  'Asked to talk to a person': { hi: 'किसी इंसान से बात करना चाहते हैं', mr: 'माणसाशी बोलायचं आहे' },
  'Asked to talk to a person about job {n}': { hi: 'नौकरी {n} के बारे में किसी इंसान से बात करना चाहते हैं', mr: 'नोकरी {n} बद्दल माणसाशी बोलायचं आहे' },
  Open: { hi: 'खोलें', mr: 'उघडा' },
  "Check {name}'s answers": { hi: '{name} के जवाब जाँचें', mr: '{name} यांची उत्तरं तपासा' },
  'Needs a look': { hi: 'एक बार देखना होगा', mr: 'एकदा पाहावं लागेल' },
  '{why} · job {n}': { hi: '{why} · नौकरी {n}', mr: '{why} · नोकरी {n}' },
  Review: { hi: 'देखें', mr: 'पहा' },
  '1 worker said yes to job {n} when Kaamyab called': { hi: 'Kaamyab के कॉल पर 1 कामगार ने नौकरी {n} के लिए हाँ कहा', mr: 'Kaamyab च्या कॉलवर 1 कामगाराने नोकरी {n} साठी हो म्हटलं' },
  '{count} workers said yes to job {n} when Kaamyab called': { hi: 'Kaamyab के कॉल पर {count} कामगारों ने नौकरी {n} के लिए हाँ कहा', mr: 'Kaamyab च्या कॉलवर {count} कामगारांनी नोकरी {n} साठी हो म्हटलं' },
  'Kaamyab called them for you and they want the job': { hi: 'Kaamyab ने आपकी ओर से कॉल किया, और उन्हें यह नौकरी चाहिए', mr: 'Kaamyab ने तुमच्या वतीने कॉल केला, आणि त्यांना ही नोकरी हवी आहे' },
  'Job {n}: {warning}': { hi: 'नौकरी {n}: {warning}', mr: 'नोकरी {n}: {warning}' },
  'Loosen that requirement with your client to get more candidates': { hi: 'ज़्यादा उम्मीदवारों के लिए क्लाइंट से यह शर्त थोड़ी ढीली करवाएँ', mr: 'जास्त उमेदवारांसाठी क्लायंटशी बोलून ही अट थोडी शिथिल करा' },
  'Only {n} candidates left in your pack': { hi: 'आपके पैक में सिर्फ़ {n} उम्मीदवार बचे हैं', mr: 'तुमच्या पॅकमध्ये फक्त {n} उमेदवार उरले आहेत' },
  'Your free trial is used up': { hi: 'आपका मुफ़्त ट्रायल खत्म हो गया', mr: 'तुमची मोफत ट्रायल संपली' },
  'Your pack is used up': { hi: 'आपका पैक खत्म हो गया', mr: 'तुमचा पॅक संपला' },
  'Pick a pack to keep getting candidates': { hi: 'उम्मीदवार मिलते रहें, इसके लिए एक पैक चुनें', mr: 'उमेदवार मिळत राहण्यासाठी एक पॅक निवडा' },
  'Renews on {date}': { hi: '{date} को फिर से शुरू होगा', mr: '{date} ला पुन्हा सुरू होईल' },
  'a caller': { hi: 'एक कॉलर', mr: 'एक कॉलर' },
  'See the call': { hi: 'कॉल देखें', mr: 'कॉल पहा' },
  'Check answers': { hi: 'जवाब देखें', mr: 'उत्तरं पहा' },
  'Meet them': { hi: 'उनसे मिलें', mr: 'त्यांना भेटा' },
  'See the job': { hi: 'नौकरी देखें', mr: 'नोकरी पहा' },
  '1 worker wants job {n}': { hi: '1 कामगार को नौकरी {n} चाहिए', mr: '1 कामगाराला नोकरी {n} हवी आहे' },
  '{count} workers want job {n}': { hi: '{count} कामगारों को नौकरी {n} चाहिए', mr: '{count} कामगारांना नोकरी {n} हवी आहे' },
  'Kaamyab called them from the network. Their number is unlocked.': { hi: 'Kaamyab ने नेटवर्क से उन्हें कॉल किया। उनका नंबर खुल गया है।', mr: 'Kaamyab ने नेटवर्कमधून त्यांना कॉल केला. त्यांचा नंबर उघडला आहे.' },
  'See plan': { hi: 'प्लान देखें', mr: 'प्लॅन पहा' },
  'Free trial': { hi: 'मुफ़्त ट्रायल', mr: 'मोफत ट्रायल' },

  // ---- review reasons (from the call engine)
  'Area unclear': { hi: 'इलाका साफ़ नहीं', mr: 'भाग स्पष्ट नाही' },
  'Shift answer unclear': { hi: 'शिफ्ट का जवाब साफ़ नहीं', mr: 'शिफ्टचं उत्तर स्पष्ट नाही' },
  'Aadhaar answer unclear': { hi: 'आधार का जवाब साफ़ नहीं', mr: 'आधारचं उत्तर स्पष्ट नाही' },
  'Age unclear': { hi: 'उम्र साफ़ नहीं', mr: 'वय स्पष्ट नाही' },
  'Dates answer unclear': { hi: 'तारीखों का जवाब साफ़ नहीं', mr: 'तारखांचं उत्तर स्पष्ट नाही' },
  'Reading answer unclear': { hi: 'पढ़ने का जवाब साफ़ नहीं', mr: 'वाचनाचं उत्तर स्पष्ट नाही' },
  'Police verification answer unclear': { hi: 'पुलिस वेरिफ़िकेशन का जवाब साफ़ नहीं', mr: 'पोलीस पडताळणीचं उत्तर स्पष्ट नाही' },
  'Asked for a person': { hi: 'किसी इंसान से बात करना चाहते हैं', mr: 'माणसाशी बोलायचं आहे' },
  'Read-back not confirmed': { hi: 'शर्तें दोहराने पर हाँ नहीं कहा', mr: 'अटी पुन्हा सांगितल्यावर हो म्हटलं नाही' },
  'Caller said the read-back was wrong': { hi: 'कॉल करने वाले ने कहा कि दोहराई गई बात गलत थी', mr: 'कॉल करणाऱ्याने सांगितलं की पुन्हा सांगितलेलं चुकीचं होतं' },
  '"{label}" answer unclear': { hi: '"{label}" का जवाब साफ़ नहीं', mr: '"{label}" चं उत्तर स्पष्ट नाही' },
  'Pay answer unclear': { hi: 'वेतन का जवाब साफ़ नहीं', mr: 'पगाराचं उत्तर स्पष्ट नाही' },
  'Did not accept the pay, shift or days': { hi: 'वेतन, शिफ्ट या दिन मंज़ूर नहीं किए', mr: 'पगार, शिफ्ट किंवा दिवस मान्य केले नाहीत' },
  'Terms read-back not confirmed': { hi: 'शर्तें दोहराने पर हाँ नहीं कहा', mr: 'अटी पुन्हा सांगितल्यावर हो म्हटलं नाही' },
  'Needs a different interview time': { hi: 'इंटरव्यू का दूसरा समय चाहिए', mr: 'मुलाखतीसाठी दुसरी वेळ हवी आहे' },
  'Interview time not confirmed': { hi: 'इंटरव्यू का समय पक्का नहीं हुआ', mr: 'मुलाखतीची वेळ नक्की झाली नाही' },

  // ---- intent signals (why each one was met or not)
  'Said yes to the pay, shift and days': { hi: 'वेतन, शिफ्ट और दिनों के लिए हाँ कहा', mr: 'पगार, शिफ्ट आणि दिवसांना हो म्हटलं' },
  'Booked an interview': { hi: 'इंटरव्यू बुक किया', mr: 'मुलाखत बुक केली' },
  'Did not accept the terms': { hi: 'शर्तें मंज़ूर नहीं कीं', mr: 'अटी मान्य केल्या नाहीत' },
  'Did not confirm': { hi: 'पक्का नहीं किया', mr: 'नक्की केलं नाही' },
  'Can join this week': { hi: 'इसी हफ़्ते जॉइन कर सकते हैं', mr: 'याच आठवड्यात जॉइन करू शकतात' },
  'Joins later': { hi: 'बाद में जॉइन करेंगे', mr: 'नंतर जॉइन करतील' },
  'Join date not given': { hi: 'जॉइन करने की तारीख नहीं बताई', mr: 'जॉइन करण्याची तारीख सांगितली नाही' },
  'Expects {expected}, job pays {pay}': { hi: '{expected} चाहते हैं, नौकरी में {pay} मिलता है', mr: '{expected} अपेक्षित, नोकरीत {pay} मिळतात' },
  'Expects {expected}, more than the job pays': { hi: '{expected} चाहते हैं, जो नौकरी के वेतन से ज़्यादा है', mr: '{expected} अपेक्षित, जे नोकरीच्या पगारापेक्षा जास्त आहे' },
  'Agreed to the pay on read-back': { hi: 'शर्तें दोहराने पर वेतन मंज़ूर किया', mr: 'अटी पुन्हा सांगितल्यावर पगार मान्य केला' },
  'Pay not discussed': { hi: 'वेतन पर बात नहीं हुई', mr: 'पगारावर बोलणं झालं नाही' },
  'Asked a question': { hi: 'एक सवाल पूछा', mr: 'एक प्रश्न विचारला' },
  'No questions': { hi: 'कोई सवाल नहीं', mr: 'एकही प्रश्न नाही' },
  'Call ended early': { hi: 'कॉल जल्दी खत्म हुआ', mr: 'कॉल लवकर संपला' },
  'Stayed to the end': { hi: 'आखिर तक बात की', mr: 'शेवटपर्यंत बोलले' },
  'Call not finished': { hi: 'कॉल पूरा नहीं हुआ', mr: 'कॉल पूर्ण झाला नाही' },
  'Would also do other kinds of work': { hi: 'दूसरे काम भी करेंगे', mr: 'इतर कामंही करतील' },
  'Only this kind of work': { hi: 'सिर्फ़ यही काम', mr: 'फक्त हेच काम' },
  'Not asked': { hi: 'पूछा नहीं गया', mr: 'विचारलं नाही' },

  'Wants this job': { hi: 'यह नौकरी चाहते हैं', mr: 'ही नोकरी हवी आहे' },
  'Can start within 7 days': { hi: '7 दिन में शुरू कर सकते हैं', mr: '7 दिवसांत सुरू करू शकतात' },
  'Accepts the pay': { hi: 'वेतन मंज़ूर है', mr: 'पगार मान्य आहे' },
  'Asked about the job': { hi: 'नौकरी के बारे में पूछा', mr: 'नोकरीबद्दल विचारलं' },
  'Finished the call': { hi: 'कॉल पूरा किया', mr: 'कॉल पूर्ण केला' },
  'Open to similar roles': { hi: 'मिलते-जुलते काम के लिए तैयार', mr: 'तशाच कामांसाठी तयार' },
  // fit items
  'Lives close enough': { hi: 'पास में रहते हैं', mr: 'जवळ राहतात' },
  'Shift suits': { hi: 'शिफ्ट ठीक है', mr: 'शिफ्ट जमते' },
  'Has Aadhaar': { hi: 'आधार है', mr: 'आधार आहे' },
  'Age in range': { hi: 'उम्र सीमा में है', mr: 'वय मर्यादेत आहे' },
  'Free on the dates': { hi: 'तारीखों पर खाली हैं', mr: 'तारखांना मोकळे आहेत' },
  'Can read': { hi: 'पढ़ सकते हैं', mr: 'वाचू शकतात' },
  'Will do police verification': { hi: 'पुलिस वेरिफ़िकेशन करवाएँगे', mr: 'पोलीस पडताळणी करतील' },

  // ---- call notes the server stores
  'Calling now': { hi: 'अभी कॉल हो रहा है', mr: 'आत्ता कॉल सुरू आहे' },
  'Declined the call, asked for later': { hi: 'कॉल नहीं लिया, बाद में करने को कहा', mr: 'कॉल घेतला नाही, नंतर करायला सांगितलं' },
  'Called from the hiring line (Sarvam)': { hi: 'भर्ती लाइन पर कॉल किया (Sarvam)', mr: 'भरती लाइनवर कॉल केला (Sarvam)' },
  'Interviewed on the phone (Sarvam Voice Agents)': { hi: 'फ़ोन पर इंटरव्यू हुआ (Sarvam Voice Agents)', mr: 'फोनवर मुलाखत झाली (Sarvam Voice Agents)' },
  'Phone call placed (Sarvam Voice Agents)': { hi: 'फ़ोन कॉल लगाया (Sarvam Voice Agents)', mr: 'फोन कॉल लावला (Sarvam Voice Agents)' },
  'No answer (3 tries in 48 hours)': { hi: 'जवाब नहीं मिला (48 घंटे में 3 बार)', mr: 'उत्तर मिळालं नाही (48 तासांत 3 वेळा)' },
  'Called {n} min after applying': { hi: 'आवेदन के {n} मिनट बाद कॉल किया', mr: 'अर्जानंतर {n} मिनिटांनी कॉल केला' },
  'Rematched from {job}': { hi: '{job} से यहाँ भेजा गया', mr: '{job} मधून इथे पाठवलं' },

  // ---- when they can join, what they asked about
  Today: { hi: 'आज', mr: 'आज' },
  Tomorrow: { hi: 'कल', mr: 'उद्या' },
  'Day after tomorrow': { hi: 'परसों', mr: 'परवा' },
  Immediately: { hi: 'तुरंत', mr: 'लगेच' },
  'Next week': { hi: 'अगले हफ़्ते', mr: 'पुढच्या आठवड्यात' },
  'This week': { hi: 'इस हफ़्ते', mr: 'या आठवड्यात' },
  'Not this week': { hi: 'इस हफ़्ते नहीं', mr: 'या आठवड्यात नाही' },
  Monday: { hi: 'सोमवार', mr: 'सोमवार' },
  Tuesday: { hi: 'मंगलवार', mr: 'मंगळवार' },
  Wednesday: { hi: 'बुधवार', mr: 'बुधवार' },
  Thursday: { hi: 'गुरुवार', mr: 'गुरुवार' },
  Friday: { hi: 'शुक्रवार', mr: 'शुक्रवार' },
  Saturday: { hi: 'शनिवार', mr: 'शनिवार' },
  Sunday: { hi: 'रविवार', mr: 'रविवार' },
  'On the {n}th': { hi: '{n} तारीख को', mr: '{n} तारखेला' },
  PF: { hi: 'PF', mr: 'PF' },
  Pay: { hi: 'वेतन', mr: 'पगार' },
  'Weekly off': { hi: 'साप्ताहिक छुट्टी', mr: 'साप्ताहिक सुट्टी' },
  Timings: { hi: 'समय', mr: 'वेळ' },
  Transport: { hi: 'आने-जाने का साधन', mr: 'येण्याजाण्याची सोय' },
  Food: { hi: 'खाना', mr: 'जेवण' },
  Uniform: { hi: 'यूनिफ़ॉर्म', mr: 'युनिफॉर्म' },
  Overtime: { hi: 'ओवरटाइम', mr: 'ओव्हरटाइम' },
  'The work': { hi: 'काम', mr: 'काम' },
  Location: { hi: 'जगह', mr: 'ठिकाण' },
  Documents: { hi: 'कागज़ात', mr: 'कागदपत्रं' },
  Other: { hi: 'दूसरा', mr: 'इतर' },

  // ---- soft leads
  '{met} of {total} must-haves from the last call': { hi: 'पिछले कॉल से {total} में से {met} ज़रूरी शर्तें', mr: 'मागील कॉलवरून {total} पैकी {met} आवश्यक अटी' },
};

/** The English (with {vars} filled) in the admin's language for this request. */
export function tx(en, vars = {}, lang = reqLang()) {
  const tpl = lang === 'en' ? en : (S[en]?.[lang] ?? en);
  return String(tpl).replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

/** A sentence the call engine stored in English (a review reason, an intent "why", a join date). */
export function txStored(text, lang = reqLang()) {
  if (!text || lang === 'en') return text;
  if (S[text]?.[lang]) return S[text][lang];
  let m = /^"(.+)" answer unclear$/.exec(text);
  if (m) return tx('"{label}" answer unclear', { label: m[1] }, lang);
  m = /^Expects (₹[\d,]+), job pays (₹[\d,]+)$/.exec(text);
  if (m) return tx('Expects {expected}, job pays {pay}', { expected: m[1], pay: m[2] }, lang);
  m = /^Expects (₹[\d,]+), more than the job pays$/.exec(text);
  if (m) return tx('Expects {expected}, more than the job pays', { expected: m[1] }, lang);
  m = /^Called (\d+) min after applying$/.exec(text);
  if (m) return tx('Called {n} min after applying', { n: m[1] }, lang);
  m = /^On the (\d+)(st|nd|rd|th)$/.exec(text);
  if (m) return tx('On the {n}th', { n: m[1] }, lang);
  return text;
}

export const langName = (code, lang = reqLang()) => {
  const en = { hi: 'Hindi', mr: 'Marathi', en: 'English' }[code];
  return en ? tx(en, {}, lang) : '';
};
