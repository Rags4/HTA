"""Resolve multilingual catalogue questions and source-bound translations."""
import re
import unicodedata

from .rerank import category_request, descriptions
from .types import RetrievedChunk


_SITES = {
    "Historic Sanctuary of Machu Picchu": ("274", ("மச்சு பிச்சு",), ("माचू पिचू",)),
    "Group of Monuments at Mahabalipuram": ("249", ("மகாபலிபுரம்", "மாமல்லபுரம்"), ("महाबलीपुरम", "मामल्लपुरम")),
    "Great Living Chola Temples": ("250", ("சோழர் கோயில்கள்", "சோழர் கோவில்கள்", "பெரிய சோழர் கோயில்கள்"), ("चोल मंदिर", "महान चोल मंदिर")),
    "Group of Monuments at Hampi": ("241", ("ஹம்பி",), ("हम्पी", "हंपी")),
    "Taj Mahal": ("252", ("தாஜ்மஹால்", "தாஜ் மஹால்", "தாஜ் மகால்"), ("ताजमहल", "ताज महल")),
    "Angkor": ("668", ("அங்கோர்",), ("अंगकोर", "अंकोर")),
    "Ellora Caves": ("243", ("எல்லோரா குகைகள்",), ("एलोरा की गुफाएँ", "एलोरा की गुफाएं")),
}
_COUNTRIES = {
    "Peru": ("பெரு", "पेरू"),
    "India": ("இந்தியா", "भारत"),
    "Cambodia": ("கம்போடியா", "कंबोडिया"),
}


_GENITIVES = {
    "249": ("மாமல்லபுரத்தின்", "மகாபலிபுரத்தின்"),
    "250": ("சோழர் கோயில்களின்", "சோழர் கோவில்களின்"),
    "241": ("ஹம்பியின்",),
    "252": ("தாஜ்மஹாலின்", "தாஜ் மஹாலின்"),
    "243": ("எல்லோரா குகைகளின்",),
    "668": ("அங்கோரின்",),
}
_ALIASES = {
    "249": ("Mahabalipuram", "Mamallapuram"),
    "250": ("Chola temples", "Great Chola temples"),
    "241": ("Hampi",),
}
# Each translation is valid only when the indexed description still contains its source.
_HISTORY = {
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
                     f"{form} வரலாற்றை சொல்லுங்கள்") for form in _GENITIVES.get(uid, ())):
            return f"Tell me about {name}", "history"
        for alias in (name, *_ALIASES.get(uid, ()), *tamil, *hindi):
            a = re.escape(alias.casefold())
            if re.fullmatch(
                rf"(?:{a} ?(?:பற்றி|பற்றிச்|குறித்து)(?: சொல்லுங்கள்| சொல்லுங்க| கூறுங்கள்| சொல்| சொல்லவும்)?|"
                rf"{a} ?(?:இன் |ன் )?வரலாறு(?: என்ன)?|{a} ?(?:இன் |ன் )?வரலாற்றை கூறுங்கள்|"
                rf"{a} (?:के बारे में (?:बताओ|बताइए|बताएं|बतायें|बताइएगा|बताएँ)|का इतिहास(?: क्या है| बताइए)?)|"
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
