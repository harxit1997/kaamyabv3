// Pune areas with approximate coordinates and the ways people say them.
// Used to fuzzy-match "where do you live?" answers and to compute distance to a job site.
// `hi` and `mr` are display names; `aliases` covers Devanagari spellings (Hindi and Marathi
// speech-to-text spell some names differently) and Roman spellings from English / Hinglish.

export const AREAS = [
  { key: 'hadapsar', en: 'Hadapsar', hi: 'हडपसर', mr: 'हडपसर', lat: 18.5089, lng: 73.926, aliases: ['हडपसर', 'हड़पसर', 'hadapsar', 'hadpasar'] },
  { key: 'magarpatta', en: 'Magarpatta', hi: 'मगरपट्टा', mr: 'मगरपट्टा', lat: 18.5157, lng: 73.9276, aliases: ['मगरपट्टा', 'मगरपट्टा सिटी', 'magarpatta', 'magarpatta city'] },
  { key: 'mundhwa', en: 'Mundhwa', hi: 'मुंढवा', mr: 'मुंढवा', lat: 18.5326, lng: 73.9306, aliases: ['मुंढवा', 'मुंडवा', 'मुंधवा', 'mundhwa', 'mundwa', 'mundhava'] },
  { key: 'fursungi', en: 'Fursungi', hi: 'फुरसुंगी', mr: 'फुरसुंगी', lat: 18.4789, lng: 73.9654, aliases: ['फुरसुंगी', 'फ़ुरसुंगी', 'fursungi', 'phursungi'] },
  { key: 'manjri', en: 'Manjri', hi: 'मांजरी', mr: 'मांजरी', lat: 18.5048, lng: 73.9718, aliases: ['मांजरी', 'मंजरी', 'manjri', 'manjari'] },
  { key: 'kharadi', en: 'Kharadi', hi: 'खराडी', mr: 'खराडी', lat: 18.5515, lng: 73.9348, aliases: ['खराडी', 'खराड़ी', 'kharadi', 'kharadi bypass'] },
  { key: 'wagholi', en: 'Wagholi', hi: 'वाघोली', mr: 'वाघोली', lat: 18.5808, lng: 73.9787, aliases: ['वाघोली', 'वागोली', 'wagholi', 'vagholi'] },
  { key: 'vimannagar', en: 'Viman Nagar', hi: 'विमान नगर', mr: 'विमाननगर', lat: 18.5679, lng: 73.9143, aliases: ['विमान नगर', 'विमाननगर', 'viman nagar', 'vimannagar'] },
  { key: 'yerawada', en: 'Yerawada', hi: 'येरवडा', mr: 'येरवडा', lat: 18.5529, lng: 73.8997, aliases: ['येरवडा', 'येरवड़ा', 'yerawada', 'yerwada', 'yeravada'] },
  { key: 'kalyaninagar', en: 'Kalyani Nagar', hi: 'कल्याणी नगर', mr: 'कल्याणीनगर', lat: 18.5463, lng: 73.9033, aliases: ['कल्याणी नगर', 'कल्याणीनगर', 'kalyani nagar', 'kalyaninagar'] },
  { key: 'koregaonpark', en: 'Koregaon Park', hi: 'कोरेगांव पार्क', mr: 'कोरेगाव पार्क', lat: 18.5362, lng: 73.8939, aliases: ['कोरेगांव पार्क', 'कोरेगाव पार्क', 'koregaon park', 'kp'] },
  { key: 'wanowrie', en: 'Wanowrie', hi: 'वानवडी', mr: 'वानवडी', lat: 18.4898, lng: 73.8988, aliases: ['वानवडी', 'वानवड़ी', 'wanowrie', 'wanwadi', 'vanvadi'] },
  { key: 'kondhwa', en: 'Kondhwa', hi: 'कोंढवा', mr: 'कोंढवा', lat: 18.4697, lng: 73.89, aliases: ['कोंढवा', 'कोंडवा', 'कोंधवा', 'kondhwa', 'kondwa'] },
  { key: 'undri', en: 'Undri', hi: 'उंड्री', mr: 'उंड्री', lat: 18.4573, lng: 73.9198, aliases: ['उंड्री', 'उंडरी', 'undri'] },
  { key: 'bibwewadi', en: 'Bibwewadi', hi: 'बिबवेवाडी', mr: 'बिबवेवाडी', lat: 18.4715, lng: 73.8636, aliases: ['बिबवेवाडी', 'बिबवेवाड़ी', 'bibwewadi', 'bibvewadi'] },
  { key: 'katraj', en: 'Katraj', hi: 'कात्रज', mr: 'कात्रज', lat: 18.4529, lng: 73.8652, aliases: ['कात्रज', 'katraj'] },
  { key: 'swargate', en: 'Swargate', hi: 'स्वारगेट', mr: 'स्वारगेट', lat: 18.5018, lng: 73.8636, aliases: ['स्वारगेट', 'swargate'] },
  { key: 'camp', en: 'Camp', hi: 'कैंप', mr: 'कॅम्प', lat: 18.5122, lng: 73.8807, aliases: ['कैंप', 'कॅम्प', 'camp', 'pune camp'] },
  { key: 'punestation', en: 'Pune Station', hi: 'पुणे स्टेशन', mr: 'पुणे स्टेशन', lat: 18.5289, lng: 73.8744, aliases: ['पुणे स्टेशन', 'pune station', 'station'] },
  { key: 'shivajinagar', en: 'Shivajinagar', hi: 'शिवाजीनगर', mr: 'शिवाजीनगर', lat: 18.5308, lng: 73.8475, aliases: ['शिवाजीनगर', 'शिवाजी नगर', 'shivajinagar', 'shivaji nagar'] },
  { key: 'deccan', en: 'Deccan', hi: 'डेक्कन', mr: 'डेक्कन', lat: 18.5167, lng: 73.8414, aliases: ['डेक्कन', 'डेकन', 'deccan', 'deccan gymkhana'] },
  { key: 'kothrud', en: 'Kothrud', hi: 'कोथरूड', mr: 'कोथरूड', lat: 18.5074, lng: 73.8077, aliases: ['कोथरूड', 'कोथरुड', 'kothrud', 'kotrud'] },
  { key: 'karvenagar', en: 'Karve Nagar', hi: 'कर्वे नगर', mr: 'कर्वेनगर', lat: 18.4898, lng: 73.8204, aliases: ['कर्वे नगर', 'कर्वेनगर', 'karve nagar', 'karvenagar'] },
  { key: 'warje', en: 'Warje', hi: 'वारजे', mr: 'वारजे', lat: 18.4836, lng: 73.8009, aliases: ['वारजे', 'warje', 'varje'] },
  { key: 'sinhagadroad', en: 'Sinhagad Road', hi: 'सिंहगड रोड', mr: 'सिंहगड रोड', lat: 18.4766, lng: 73.8228, aliases: ['सिंहगड रोड', 'सिंहगढ़ रोड', 'sinhagad road', 'singhad road'] },
  { key: 'dhayari', en: 'Dhayari', hi: 'धायरी', mr: 'धायरी', lat: 18.4472, lng: 73.8115, aliases: ['धायरी', 'dhayari', 'dhayri'] },
  { key: 'ambegaon', en: 'Ambegaon', hi: 'आंबेगांव', mr: 'आंबेगाव', lat: 18.4511, lng: 73.8406, aliases: ['आंबेगांव', 'आंबेगाव', 'अंबेगांव', 'ambegaon'] },
  { key: 'aundh', en: 'Aundh', hi: 'औंध', mr: 'औंध', lat: 18.5602, lng: 73.8076, aliases: ['औंध', 'aundh', 'oundh'] },
  { key: 'baner', en: 'Baner', hi: 'बाणेर', mr: 'बाणेर', lat: 18.559, lng: 73.7868, aliases: ['बाणेर', 'बानेर', 'baner'] },
  { key: 'balewadi', en: 'Balewadi', hi: 'बालेवाडी', mr: 'बालेवाडी', lat: 18.5763, lng: 73.7792, aliases: ['बालेवाडी', 'बालेवाड़ी', 'balewadi'] },
  { key: 'pashan', en: 'Pashan', hi: 'पाषाण', mr: 'पाषाण', lat: 18.5362, lng: 73.7949, aliases: ['पाषाण', 'पाशान', 'pashan'] },
  { key: 'wakad', en: 'Wakad', hi: 'वाकड', mr: 'वाकड', lat: 18.5986, lng: 73.7608, aliases: ['वाकड', 'वाकड़', 'wakad', 'vakad'] },
  { key: 'hinjewadi', en: 'Hinjewadi', hi: 'हिंजवडी', mr: 'हिंजवडी', lat: 18.5913, lng: 73.7389, aliases: ['हिंजवडी', 'हिंजेवाडी', 'हिंजवड़ी', 'hinjewadi', 'hinjawadi'] },
  { key: 'tathawade', en: 'Tathawade', hi: 'ताथवडे', mr: 'ताथवडे', lat: 18.6223, lng: 73.7484, aliases: ['ताथवडे', 'ताथवड़े', 'tathawade'] },
  { key: 'ravet', en: 'Ravet', hi: 'रावेत', mr: 'रावेत', lat: 18.6487, lng: 73.7456, aliases: ['रावेत', 'ravet'] },
  { key: 'pimplesaudagar', en: 'Pimple Saudagar', hi: 'पिंपले सौदागर', mr: 'पिंपळे सौदागर', lat: 18.5987, lng: 73.7997, aliases: ['पिंपळे सौदागर', 'पिंपले सौदागर', 'pimple saudagar'] },
  { key: 'thergaon', en: 'Thergaon', hi: 'थेरगांव', mr: 'थेरगाव', lat: 18.6153, lng: 73.7867, aliases: ['थेरगांव', 'थेरगाव', 'thergaon', 'thergav'] },
  { key: 'punawale', en: 'Punawale', hi: 'पुनावले', mr: 'पुनावळे', lat: 18.6304, lng: 73.7356, aliases: ['पुनावले', 'पुनावळे', 'पुणावळे', 'punawale', 'punavale'] },
  { key: 'chakan', en: 'Chakan', hi: 'चाकण', mr: 'चाकण', lat: 18.7606, lng: 73.8636, aliases: ['चाकण', 'चाकन', 'chakan', 'chakan midc'] },
  { key: 'pimpri', en: 'Pimpri', hi: 'पिंपरी', mr: 'पिंपरी', lat: 18.6298, lng: 73.7997, aliases: ['पिंपरी', 'पिम्परी', 'pimpri'] },
  { key: 'chinchwad', en: 'Chinchwad', hi: 'चिंचवड', mr: 'चिंचवड', lat: 18.6446, lng: 73.7929, aliases: ['चिंचवड', 'चिंचवड़', 'chinchwad', 'chinchvad'] },
  { key: 'nigdi', en: 'Nigdi', hi: 'निगडी', mr: 'निगडी', lat: 18.6517, lng: 73.7713, aliases: ['निगडी', 'निगड़ी', 'nigdi'] },
  { key: 'bhosari', en: 'Bhosari', hi: 'भोसरी', mr: 'भोसरी', lat: 18.6219, lng: 73.8497, aliases: ['भोसरी', 'bhosari'] },
  { key: 'vishrantwadi', en: 'Vishrantwadi', hi: 'विश्रांतवाडी', mr: 'विश्रांतवाडी', lat: 18.5733, lng: 73.8784, aliases: ['विश्रांतवाडी', 'विश्रांतवाड़ी', 'vishrantwadi'] },
  { key: 'dhanori', en: 'Dhanori', hi: 'धानोरी', mr: 'धानोरी', lat: 18.5918, lng: 73.8995, aliases: ['धानोरी', 'dhanori'] },
  { key: 'lohegaon', en: 'Lohegaon', hi: 'लोहगांव', mr: 'लोहगाव', lat: 18.5918, lng: 73.9196, aliases: ['लोहगांव', 'लोहगाव', 'lohegaon', 'lohgaon'] },
  { key: 'keshavnagar', en: 'Keshav Nagar', hi: 'केशव नगर', mr: 'केशवनगर', lat: 18.5309, lng: 73.9417, aliases: ['केशव नगर', 'केशवनगर', 'keshav nagar', 'keshavnagar'] },
];

export const AREA_BY_KEY = Object.fromEntries(AREAS.map((a) => [a.key, a]));

/** Road distance estimate in km: straight-line distance times 1.3, rounded. */
export function distanceKm(a, b) {
  if (!a || !b) return null;
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  const km = 2 * R * Math.asin(Math.sqrt(h)) * 1.3;
  return Math.max(1, Math.round(km));
}

export function areaName(key, lang = 'en') {
  const a = AREA_BY_KEY[key];
  return a ? a[lang] || a.en : key;
}
