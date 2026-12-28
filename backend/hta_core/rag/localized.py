"""Resolve multilingual catalogue questions and source-bound translations."""
import re
import unicodedata

from .rerank import category_request, descriptions
from .types import RetrievedChunk


_SITES = {
    'Red Fort Complex': ('231', ('செங்கோட்டை',), ('लाल किला', 'लाल किले')),
    "Humayun's Tomb, Delhi": ('232', ('ஹுமாயூனின் கல்லறை',), ('हुमायूँ का मकबरा', 'हुमायूँ के मकबरे')),
    'Buddhist Monuments at Sanchi': ('524', ('சாஞ்சி',), ('सांची',)),
    'Elephanta Caves': ('244', ('எலிபெண்டா குகைகள்',), ('एलिफेंटा की गुफाएँ',)),
    'Fatehpur Sikri': ('255', ('பதேபூர் சிக்ரி',), ('फतेहपुर सीकरी',)),
    'Acropolis, Athens': ('404', ('ஏதென்ஸ் அக்ரோபொலிஸ்',), ('एथेंस का एक्रोपोलिस',)),
    'The Great Wall': ('438', ('சீனப் பெருஞ்சுவர்',), ('चीन की महान दीवार',)),
    'Petra': ('326', ('பெட்ரா',), ('पेट्रा',)),
    'Palace and Park of Versailles': ('83', ('வெர்சாய் அரண்மனை',), ('वर्साय का महल',)),
    'Brasilia': ('445', ('பிரேசிலியா',), ('ब्रासीलिया',)),
    "Ajanta Caves": ("242", ("அஜந்தா குகைகள்", "அஜந்தா"), ("अजंता गुफाएँ", "अजंता की गुफाएँ", "अजंता", "अजंता की गुफाओं")),
    "Agra Fort": ("251", ("ஆக்ரா கோட்டை", "ஆக்ரா செங்கோட்டை"), ("आगरा का किला", "आगरा के किले", "आगरा किला")),
    "Qutb Minar and its Monuments, Delhi": ("233", ("குதுப் மினார்", "குதுப்மினார்"), ("कुतुब मीनार", "क़ुतुब मीनार")),
    "Historic Sanctuary of Machu Picchu": ("274", ("மச்சு பிச்சு",), ("माचू पिचू",)),
    "Group of Monuments at Mahabalipuram": ("249", ("மகாபலிபுரம்", "மாமல்லபுரம்"), ("महाबलीपुरम", "मामल्लपुरम")),
    "Great Living Chola Temples": ("250", ("சோழர் கோயில்கள்", "சோழர் கோவில்கள்", "பெரிய சோழர் கோயில்கள்"), ("चोल मंदिर", "महान चोल मंदिर")),
    "Group of Monuments at Hampi": ("241", ("ஹம்பி",), ("हम्पी", "हंपी")),
    "Taj Mahal": ("252", ("தாஜ்மஹால்", "தாஜ் மஹால்", "தாஜ் மகால்"), ("ताजमहल", "ताज महल")),
    "Angkor": ("668", ("அங்கோர்",), ("अंगकोर", "अंकोर")),
    "Ellora Caves": ("243", ("எல்லோரா குகைகள்",), ("एलोरा की गुफाएँ", "एलोरा की गुफाएं")),
}
_COUNTRIES = {
    "China": ("சீனா", "चीन"),
    "Greece": ("கிரீஸ்", "ग्रीस"),
    "Brazil": ("பிரேசில்", "ब्राज़ील"),
    "Jordan": ("ஜோர்டான்", "जॉर्डन"),
    "France": ("பிரான்ஸ்", "फ्रांस"),
    "Peru": ("பெரு", "पेरू"),
    "India": ("இந்தியா", "भारत"),
    "Cambodia": ("கம்போடியா", "कंबोडिया"),
}


_GENITIVES = {
    "242": ("அஜந்தா குகைகளின்", "அஜந்தாவின்"),
    "251": ("ஆக்ரா கோட்டையின்",),
    "233": ("குதுப் மினாரின்", "குதுப்மினாரின்"),
    "274": ("மச்சு பிச்சுவின்",),
    "249": ("மாமல்லபுரத்தின்", "மகாபலிபுரத்தின்"),
    "250": ("சோழர் கோயில்களின்", "சோழர் கோவில்களின்"),
    "241": ("ஹம்பியின்",),
    "252": ("தாஜ்மஹாலின்", "தாஜ் மஹாலின்"),
    "243": ("எல்லோரா குகைகளின்",),
    "668": ("அங்கோரின்",),
}
_ALIASES = {
    '231': ('Red Fort',),
    '232': ("Humayun's Tomb",),
    '524': ('Sanchi',),
    '244': ('Elephanta',),
    '404': ('Acropolis',),
    '438': ('Great Wall of China',),
    '83': ('Versailles',),
    '445': ('Brasília',),
    "233": ("Qutub Minar", "Qutb Minar"),
    "274": ("Machu Picchu",),
    "249": ("Mahabalipuram", "Mamallapuram"),
    "250": ("Chola temples", "Great Chola temples"),
    "241": ("Hampi",),
}
# Each translation is valid only when the indexed description still contains its source.
_HISTORY = {
    '231': ('The Red Fort Complex was built as the palace fort of Shahjahanabad – the new capital of the fifth Mughal Emperor of India, Shah Jahan', 'முகலாயப் பேரரசர் ஷாஜகானின் புதிய தலைநகரான ஷாஜகானாபாத்தின் அரண்மனைக் கோட்டையாக டெல்லி செங்கோட்டை கட்டப்பட்டது.', 'दिल्ली का लाल किला मुगल सम्राट शाहजहाँ की नई राजधानी शाहजहानाबाद के शाही महल और किले के रूप में बनाया गया था।'),
    '232': ('This tomb, built in 1570, is of particular cultural significance as it was the first garden-tomb on the Indian subcontinent', '1570 இல் கட்டப்பட்ட ஹுமாயூனின் கல்லறை இந்தியத் துணைக்கண்டத்தின் முதல் தோட்டக் கல்லறையாகும்.', '1570 में बना हुमायूँ का मकबरा भारतीय उपमहाद्वीप का पहला बाग़-मकबरा था।'),
    '524': ('On a hill overlooking the plain and about 40 km from Bhopal, the site of Sanchi comprises a group of Buddhist monuments (monolithic pillars, palaces, temples and monasteries)', 'போபாலிலிருந்து சுமார் 40 கி.மீ. தொலைவில் உள்ள சாஞ்சி மலையில் ஒற்றைக்கல் தூண்கள், அரண்மனைகள், கோயில்கள் மற்றும் மடங்கள் கொண்ட பௌத்த நினைவுச்சின்னங்கள் உள்ளன.', 'भोपाल से लगभग 40 किलोमीटर दूर सांची की पहाड़ी पर बौद्ध स्मारकों में एकाश्म स्तंभ, महल, मंदिर और मठ शामिल हैं।'),
    '244': ("The 'City of Caves', on an island in the Sea of Oman close to Mumbai, contains a collection of rock art linked to the cult of Shiva", 'மும்பைக்கு அருகிலுள்ள தீவில் அமைந்த எலிபெண்டா குகைகளில் சிவ வழிபாட்டுடன் தொடர்புடைய பாறைக் கலைப் படைப்புகள் உள்ளன.', 'मुंबई के पास एक द्वीप पर स्थित एलिफेंटा की गुफाओं में शिव की उपासना से जुड़ी शैलकला है।'),
    '255': ('Built during the second half of the 16th century by the Emperor Akbar, Fatehpur Sikri (the City of Victory) was the capital of the Mughal Empire for only some 10 years', '16 ஆம் நூற்றாண்டின் பிற்பகுதியில் அக்பர் கட்டிய பதேபூர் சிக்ரி சுமார் 10 ஆண்டுகள் மட்டுமே முகலாயப் பேரரசின் தலைநகரமாக இருந்தது.', '16वीं शताब्दी के उत्तरार्ध में अकबर ने फतेहपुर सीकरी बनवाई। यह केवल लगभग 10 वर्ष तक मुगल साम्राज्य की राजधानी रही।'),
    '404': ('The Acropolis of Athens and its monuments are universal symbols of the classical spirit and civilization and form the greatest architectural and artistic complex bequeathed by Greek Antiquity to the world', 'ஏதென்ஸ் அக்ரோபொலிஸும் அதன் நினைவுச்சின்னங்களும் பண்டைய கிரேக்கக் கட்டிடக்கலை மற்றும் கலை மரபின் முக்கிய அடையாளங்களாக விளங்குகின்றன.', 'एथेंस का एक्रोपोलिस और उसके स्मारक प्राचीन यूनानी वास्तुकला और कला की विरासत के प्रमुख प्रतीक हैं।'),
    '438': ('In c. 220 B.C., under Qin Shi Huang, sections of earlier fortifications were joined together to form a united defence system against invasions from the north', 'கி.மு. 220 அளவில் சின் ஷி ஹுவாங் ஆட்சியில் வடக்கிலிருந்து வரும் படையெடுப்புகளைத் தடுக்க ஏற்கெனவே இருந்த அரண்களின் பகுதிகள் இணைக்கப்பட்டன.', 'लगभग 220 ईसा पूर्व चिन शी हुआंग के शासन में उत्तर से होने वाले आक्रमणों को रोकने के लिए पुरानी किलेबंदियों के हिस्से जोड़े गए।'),
    '326': ('Inhabited since prehistoric times, this Nabataean caravan-city, situated between the Red Sea and the Dead Sea, was an important crossroads between Arabia, Egypt and Syria-Phoenicia', 'செங்கடலுக்கும் சாக்கடலுக்கும் இடையில் அமைந்த பெட்ராவில் வரலாற்றுக்கு முந்தைய காலத்திலிருந்தே மக்கள் வாழ்ந்தனர். நபதேயர்களின் இந்த நகரம் வணிகப் பாதைகள் சந்திக்கும் முக்கிய இடமாக இருந்தது.', 'लाल सागर और मृत सागर के बीच स्थित पेट्रा में प्रागैतिहासिक काल से लोग रहते थे। नबातियों का यह नगर कारवाँ मार्गों का महत्वपूर्ण संगम था।'),
    '83': ('The Palace of Versailles was the principal residence of the French kings from the time of Louis XIV to Louis XVI', 'பதினான்காம் லூயி முதல் பதினாறாம் லூயி வரை பிரான்ஸ் மன்னர்களின் முதன்மை வசிப்பிடமாக வெர்சாய் அரண்மனை இருந்தது.', 'लुई चौदहवें से लुई सोलहवें तक वर्साय का महल फ्रांस के राजाओं का मुख्य निवास था।'),
    '445': ('Brasilia, a capital created ex nihilo in the centre of the country in 1956, was a landmark in the history of town planning', '1956 இல் நாட்டின் மத்திய பகுதியில் புதிதாக உருவாக்கப்பட்ட தலைநகர் பிரேசிலியா நகரத் திட்டமிடல் வரலாற்றில் ஒரு மைல்கல்லாக அமைந்தது.', '1956 में देश के मध्य में नई राजधानी ब्रासीलिया का निर्माण नगर नियोजन के इतिहास में एक महत्वपूर्ण पड़ाव था।'),
    "242": (
        "The first Buddhist cave monuments at Ajanta date from the 2nd and 1st centuries B.C. During the Gupta period (5th and 6th centuries A.D.), many more richly decorated caves were added to the original group.",
        "அஜந்தாவின் முதல் பௌத்தக் குகை நினைவுச்சின்னங்கள் கி.மு. 2 மற்றும் 1 ஆம் நூற்றாண்டுகளைச் சேர்ந்தவை. குப்தர் காலத்தில், கி.பி. 5 மற்றும் 6 ஆம் நூற்றாண்டுகளில், நுட்பமாக அலங்கரிக்கப்பட்ட பல குகைகள் சேர்க்கப்பட்டன.",
        "अजंता की पहली बौद्ध गुफाएँ ईसा पूर्व दूसरी और पहली शताब्दी की हैं। गुप्त काल में, ईस्वी पाँचवीं और छठी शताब्दी में, कई और अलंकृत गुफाएँ जोड़ी गईं।"),
    "251": (
        "Near the gardens of the Taj Mahal stands the important 16th-century Mughal monument known as the Red Fort of Agra. This powerful fortress of red sandstone encompasses, within its 2.5-km-long enclosure walls, the imperial city of the Mughal rulers.",
        "தாஜ்மஹால் தோட்டங்களுக்கு அருகிலுள்ள ஆக்ரா செங்கோட்டை 16 ஆம் நூற்றாண்டைச் சேர்ந்த முகலாய நினைவுச்சின்னம். சிவப்பு மணற்கல்லால் கட்டப்பட்ட இந்தக் கோட்டையின் 2.5 கி.மீ. நீள மதில்களுக்குள் முகலாயர்களின் அரச நகரம் அமைந்துள்ளது.",
        "ताजमहल के बागों के पास स्थित आगरा का लाल किला 16वीं शताब्दी का मुगल स्मारक है। लाल बलुआ पत्थर के इस किले की 2.5 किलोमीटर लंबी दीवारों के भीतर मुगल शासकों की शाही नगरी है।"),
    "233": (
        "Built in the early 13th century a few kilometres south of Delhi, the red sandstone tower of Qutb Minar is 72.5 m high",
        "டெல்லிக்குத் தெற்கே சில கிலோமீட்டர் தொலைவில் குதுப் மினார் 13 ஆம் நூற்றாண்டின் தொடக்கத்தில் கட்டப்பட்டது. சிவப்பு மணற்கல்லால் ஆன இந்தக் கோபுரத்தின் உயரம் 72.5 மீட்டர்.",
        "दिल्ली से कुछ किलोमीटर दक्षिण में कुतुब मीनार का निर्माण 13वीं शताब्दी की शुरुआत में हुआ। लाल बलुआ पत्थर की यह मीनार 72.5 मीटर ऊँची है।"),
    "274": (
        "It was probably the most amazing urban creation of the Inca Empire at its height; its giant walls, terraces and ramps seem as if they have been cut naturally in the continuous rock escarpments.",
        "இன்கா பேரரசு உச்சத்தில் இருந்தபோது உருவான மிக வியப்பூட்டும் நகரம் மச்சு பிச்சுவாக இருக்கலாம். அதன் பிரம்மாண்டமான சுவர்கள், படிநிலைகள் மற்றும் சாய்வுப் பாதைகள் பாறைச் சரிவிலேயே செதுக்கப்பட்டதுபோல் தோன்றுகின்றன.",
        "माचू पिचू अपने उत्कर्ष पर रहे इंका साम्राज्य की संभवतः सबसे अद्भुत शहरी रचना थी। इसकी विशाल दीवारें, सीढ़ीनुमा सतहें और ढलवाँ रास्ते ऐसे दिखते हैं जैसे चट्टानों को काटकर बनाए गए हों।"),
    "249": (
        "This group of sanctuaries, founded by the Pallava kings, was carved out of rock along the Coromandel coast in the 7th and 8th centuries.",
        "மாமல்லபுரத்தில் பல்லவ மன்னர்கள் நிறுவிய இந்தக் கோயில்கள் 7 மற்றும் 8 ஆம் நூற்றாண்டுகளில் சோழமண்டலக் கடற்கரையில் பாறைகளைக் குடைந்து உருவாக்கப்பட்டன.",
        "महाबलीपुरम में पल्लव राजाओं द्वारा स्थापित ये मंदिर 7वीं और 8वीं शताब्दी में कोरोमंडल तट पर चट्टानों को तराशकर बनाए गए थे।"),
    "250": (
        "The Great Living Chola Temples were built by kings of the Chola Empire, which stretched over all of south India and the neighbouring islands. The site includes three great 11th- and 12th-century Temples",
        "சோழப் பேரரசின் மன்னர்கள் கட்டிய இந்த மூன்று கோயில்களும் 11 மற்றும் 12 ஆம் நூற்றாண்டுகளைச் சேர்ந்தவை.",
        "चोल साम्राज्य के राजाओं ने इन मंदिरों का निर्माण करवाया था। इस स्थल में 11वीं और 12वीं शताब्दी के तीन मंदिर शामिल हैं।"),
    "241": (
        "The austere, grandiose site of Hampi was the last capital of the last great Hindu Kingdom of Vijayanagar. Its fabulously rich princes built Dravidian temples and palaces",
        "ஹம்பி விஜயநகர அரசின் கடைசித் தலைநகரமாக இருந்தது. அதன் இளவரசர்கள் திராவிடப் பாணியில் கோயில்களையும் அரண்மனைகளையும் கட்டினர்.",
        "हम्पी विजयनगर राज्य की अंतिम राजधानी थी। इसके राजकुमारों ने द्रविड़ शैली के मंदिर और महल बनवाए।"),
    "252": (
        "An immense mausoleum of white marble, built in Agra between 1631 and 1648 by order of the Mughal emperor Shah Jahan in memory of his favourite wife",
        "முகலாயப் பேரரசர் ஷாஜகானின் ஆணைப்படி அவரது மனைவியின் நினைவாக ஆக்ராவில் 1631 முதல் 1648 வரை வெள்ளைப் பளிங்கால் தாஜ்மஹால் கட்டப்பட்டது.",
        "मुगल सम्राट शाहजहाँ के आदेश पर उनकी पत्नी की याद में आगरा में 1631 से 1648 के बीच सफेद संगमरमर का ताजमहल बनाया गया था।"),
    "243": (
        "Ellora, with its uninterrupted sequence of monuments dating from A.D. 600 to 1000",
        "எல்லோராவின் நினைவுச்சின்னங்கள் கி.பி. 600 முதல் 1000 வரையிலான காலத்தைச் சேர்ந்தவை.",
        "एलोरा के स्मारक 600 से 1000 ईस्वी के काल के हैं।"),
    "668": (
        "Angkor Archaeological Park contains the magnificent remains of the different capitals of the Khmer Empire, from the 9th to the 15th century.",
        "அங்கோர் தொல்லியல் பூங்காவில் 9 முதல் 15 ஆம் நூற்றாண்டு வரையிலான கெமர் பேரரசின் பல்வேறு தலைநகரங்களின் எச்சங்கள் உள்ளன.",
        "अंगकोर पुरातात्विक उद्यान में 9वीं से 15वीं शताब्दी तक के खमेर साम्राज्य की विभिन्न राजधानियों के अवशेष हैं।"),
}
_CATEGORIES = {
    "natural": ("இயற்கை", "प्राकृतिक"),
    "cultural": ("கலாச்சார", "सांस्कृतिक"),
    "mixed": ("கலப்பு", "मिश्रित"),
}


# Answer a focused question only if the verified description covers that topic.
_TOPICS = {
    "period": ({"242", "249", "250", "251", "252", "233", "243", "255", "232", "438", "445"},
               ("எப்போது கட்டப்பட்டது", "எந்தக் காலத்தைச் சேர்ந்தது", "का निर्माण कब हुआ", "कब बना था")),
    "builder": ({"249", "250", "252", "255"},
                ("யார் கட்டியது", "யார் கட்டினார்கள்", "किसने बनवाया", "का निर्माण किसने करवाया")),
    "art": ({"244", "241", "233", "251", "274", "524", "404"},
            ("கட்டிடக்கலை பற்றி சொல்லுங்கள்", "கலைச் சிறப்பு என்ன", "की वास्तुकला बताइए", "की कला का महत्व क्या है")),
    "role": ({"241", "668", "231", "232", "255", "326", "83", "445", "404", "438"},
             ("வரலாற்று முக்கியத்துவம் என்ன", "का ऐतिहासिक महत्व क्या है")),
}


def resolve(question: str, language: str) -> tuple[str, str]:
    """Canonical retrieval text and intent. Keep original question for display."""
    q = " ".join(unicodedata.normalize("NFC", question).split()).rstrip("?.।!").strip().casefold()
    lang = language.lower().split("-")[0]
    for category, (ta, hi) in _CATEGORIES.items():
        if (re.fullmatch(rf"{ta} (?:உலக )?பாரம்பரிய (?:தளங்கள்|இடங்கள்)(?: எவை| யாவை)?", q)
                or re.fullmatch(rf"{hi} (?:विश्व )?धरोहर स्थल(?: कौन[ -]कौन से हैं| कौन से हैं| बताइए| बताएं)?", q)):
            return f"List {category} heritage sites", "list"
    for name, (uid, tamil, hindi) in _SITES.items():
        if any(q in (f"{form} வரலாறு என்ன", f"{form} வரலாறு", f"{form} வரலாற்றை கூறுங்கள்",
                     f"{form} வரலாற்றை சொல்லுங்கள்", f"{form} வரலாற்றைக் கூறுங்கள்", f"{form} வரலாற்றைச் சொல்லுங்கள்") for form in _GENITIVES.get(uid, ())):
            return f"Tell me about {name}", "history"
        for alias in (name, *_ALIASES.get(uid, ()), *tamil, *hindi):
            if lang in ("ta", "hi") and q.startswith(alias.casefold() + " "):
                suffix = q[len(alias.casefold()):].strip()
                if any(uid in ids and suffix in forms for ids, forms in _TOPICS.values()):
                    return f"Tell me about {name}", "history"
            a = re.escape(alias.casefold())
            if re.fullmatch(
                rf"(?:{a} ?(?:பற்றி|பற்றிச்|பற்றிக்|குறித்து)(?: சொல்லுங்கள்| சொல்லுங்க| கூறுங்கள்| சொல்| சொல்லவும்| விவரிக்கவும்)?|"
                rf"{a} ?(?:இன் |ன் )?வரலாறு(?: என்ன)?|{a} ?(?:இன் |ன் )?வரலாற்றை கூறுங்கள்|"
                rf"{a} (?:के बारे में (?:बताओ|बताइए|बताएं|बतायें|बताइएगा|बताएँ)|का इतिहास(?: क्या है| बताइए| बताओ| बताएं| बताइये| बताइएगा)?)|"
                rf"(?:please )?(?:tell me about|describe|history of|what is the history of|tell me the history of|give me a brief history of|can you tell me about) (?:the )?{a})", q):
                return f"Tell me about {name}", "history"
            if lang in ("ta", "hi") and re.fullmatch(
                rf"(?:{a} எந்த நாட்டில் (?:உள்ளது|உள்ளன|இருக்கிறது)|{a} किस देश में (?:है|हैं|स्थित है)|"
                rf"(?:which|what) country is (?:the )?{a} in)", q):
                return name, "country"
    return question, ""


def country_site(question: str, language: str) -> str | None:
    key, intent = resolve(question, language)
    return key if intent == "country" else None


def localized_reply(key: str, intent: str, language: str, rows: list[RetrievedChunk]) -> tuple[str, str] | None:
    lang = language.lower().split("-")[0]
    if lang not in ("ta", "hi") or not rows:
        return None
    if intent == "country":
        return country_reply(key, language, rows)
    index = 0 if lang == "ta" else 1
    category = category_request(key)
    if category and all(row.site_name and (row.category or "").casefold() == category for row in rows):
        items = "\n".join(f"- {r.site_name} [Source {n}]" for n, r in enumerate(rows, 1))
        label = _CATEGORIES[category][index] + (" பாரம்பரியத் தளங்கள்" if lang == "ta" else " धरोहर स्थल")
        return f"{label}\n{items}", f"{category} heritage sites\n{items}"
    if intent == "history":
        name = key.removeprefix("Tell me about ")
        uid = _SITES[name][0]
        if uid not in _HISTORY:
            return None
        source, ta, hi = _HISTORY[uid]
        for n, row in enumerate(rows, 1):
            if row.site_name == name and row.unesco_id == uid and any(source in d for d in descriptions(row.text)):
                citation = f"[Source {n}]"
                return f"{(ta, hi)[index]} {citation}", f"{source} {citation}"
    return None


def country_reply(name: str | None, language: str, results: list[RetrievedChunk]) -> tuple[str, str] | None:
    """Return display text and its canonical claim for the existing source validator."""
    if not name:
        return None
    lang = language.lower().split("-")[0]
    site_id = _SITES[name][0]
    matches = [(rank, row) for rank, row in enumerate(results, 1)
               if row.unesco_id == site_id or row.site_name == name]
    if not matches:
        return None
    rank, first = matches[0]
    country = first.country
    if country not in _COUNTRIES or any(
        (row.unesco_id, row.site_name, row.country) != (site_id, name, country)
        for _, row in matches
    ):
        return None
    citation = f"[Source {rank}]"
    label = _COUNTRIES[country][0 if lang == "ta" else 1]
    return f"{label} {citation}", f"{name} is in {country}. {citation}"


def country_glossary(lang: str) -> str:
    index = 0 if lang == "ta" else 1
    return "; ".join(f"{country} = {labels[index]}" for country, labels in _COUNTRIES.items())


def grounding_claim(key: str, intent: str, language: str, rows: list[RetrievedChunk], answer: str) -> str:
    """Translate a complete, citation-bound country answer for lexical verification."""
    lang = language.lower().split("-")[0]
    if intent != "country" or lang not in ("hi", "ta"):
        return answer
    expected = country_reply(key, language, rows)
    if not expected:
        return ""
    label, citation = expected[0].split(" [Source ", 1)
    labels = [label]
    if lang == "hi" and label == "कंबोडिया":
        labels.append("कम्बोडिया")
    # Some models repeat the exact English row after the translated name.
    # Accept only the cited row, never arbitrary trailing text.
    row = rows[int(citation.rstrip("]")) - 1]
    echo = re.escape(f"{row.site_name}: {row.country}")
    pattern = ("(?:" + "|".join(map(re.escape, labels)) + ")"
               + rf"(?:\s+{echo})?[.।]?\s*" + re.escape("[Source " + citation) + r"[.।]?")
    if re.fullmatch(pattern, unicodedata.normalize("NFC", answer.strip())):
        return expected[1]
    return ""

def blocked_reply(language: str, default: str) -> str:
    return {
        "ta": "கிடைத்த ஆதாரங்களைக் கொண்டு இந்தப் பதிலை உறுதிப்படுத்த முடியவில்லை. அசல் யுனெஸ்கோ உரையைப் பார்க்க ‘Retrieval only’ என்பதைத் தேர்ந்தெடுக்கவும்.",
        "hi": "मिले हुए स्रोतों से इस उत्तर की पुष्टि नहीं हो सकी। मूल यूनेस्को पाठ पढ़ने के लिए ‘Retrieval only’ चुनें।",
    }.get(language.lower().split("-")[0], default)
