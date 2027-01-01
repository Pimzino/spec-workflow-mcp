# Spec Workflow MCP

[![npm version](https://img.shields.io/npm/v/@pimzino/spec-workflow-mcp?label=npm&color=blue)](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp)
[![VS Code Marketplace version](https://vsmarketplacebadges.dev/version-short/Pimzino.spec-workflow-mcp.svg?label=VS%20Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)
[![Open VSX version](https://img.shields.io/open-vsx/v/Pimzino/spec-workflow-mcp?label=Open%20VSX&color=blue)](https://open-vsx.org/extension/Pimzino/spec-workflow-mcp)
[![Tests on the main branch](https://img.shields.io/github/actions/workflow/status/Pimzino/spec-workflow-mcp/ci.yml?branch=main&event=push&label=tests)](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/ci.yml?query=branch%3Amain)
[![Licence](https://img.shields.io/github/license/Pimzino/spec-workflow-mcp?label=licence&color=blue)](LICENSE)

‏Spec Workflow هو خادم MCP يجعل وكيل البرمجة بالذكاء الاصطناعي يكتب خطة قبل أن يكتب الكود. تراجع كل جزء من الخطة في لوحة معلومات على جهازك، ولا يتابع الوكيل العمل إلا بعد موافقتك.

[English](README.md) | [日本語](README.ja.md) | [中文](README.zh.md) | [Español](README.es.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [Italiano](README.it.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

<a href="https://buymeacoffee.com/Pimzino"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

‏Spec Workflow مجاني ويتولى صيانته شخص واحد.

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/review.gif" alt="شخص يحدد جملة في مستند المتطلبات ويعلّق عليها ويرسل التعليق إلى الوكيل ثم يوافق على المستند التالي" width="840">

## كيف يعمل

1. **تطلب مواصفة.** مثلًا: "أنشئ مواصفة لإعادة تعيين كلمة المرور عبر البريد الإلكتروني."
2. **يكتب الوكيل ثلاثة مستندات، واحدًا بعد الآخر:** المتطلبات والتصميم والمهام.
3. **تراجع كل مستند في لوحة المعلومات.** وافق عليه، أو أضف تعليقات واطلب تعديلات. ينتظر الوكيل قرارك قبل أن يتابع.
4. **ينفذ الوكيل المهام.** تعرض لوحة المعلومات التقدم وسجلًا بما تم إنجازه.

يُحفظ كل شيء بصيغة Markdown في المجلد `.spec-workflow` داخل مشروعك.

## لوحة المعلومات

تعرض صفحة النظرة العامة ما ينتظرك ومدى تقدم كل مواصفة:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-dark.png">
  <img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-light.png" alt="صفحة النظرة العامة وفيها المراجعات المعلقة وتقدم كل مواصفة والنشاط الأخير" width="840">
</picture>

تتابع قائمة المهام الوكيل أثناء عمله:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/tasks.gif" alt="ثلاث مهام في مواصفة تكتمل واحدة بعد الأخرى، ثم تعرض السجلات ما تم إنجازه" width="840">

يعثر البحث على أي مواصفة أو مستند أو مهمة أو مراجعة باستخدام Ctrl+K:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/search.gif" alt="شخص يفتح البحث باستخدام Ctrl+K ويكتب بضعة أحرف ويفتح مستندًا ثم مهمة" width="840">

## التثبيت

تحتاج إلى [Node.js](https://nodejs.org) بالإصدار 26 أو أحدث، وإلى أداة ذكاء اصطناعي تدعم MCP، مثل Claude Code أو Codex أو Cursor.

### 1. شغّل لوحة المعلومات

نفّذ هذا الأمر في الطرفية واتركها مفتوحة:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

يفتح الأمر http://localhost:5000 في متصفحك. تعرض لوحة معلومات واحدة جميع مشاريعك. وهي أيضًا خادم MCP لها جميعًا.

لتشغيلها عند كل تسجيل دخول ومن دون طرفية، شغّل هذا بدلًا من ذلك. يشرح [التشغيل عند تسجيل الدخول](docs/CONFIGURATION.md#start-at-login) كيفية إلغائه:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on
```

إذا كنت تستخدم VS Code، فيمكنك المراجعة في [إضافة Spec Workflow](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp) بدلًا من ذلك.

### 2. أضف الخادم إلى أداة الذكاء الاصطناعي

تقبل معظم الأدوات هذا الإعداد. تضيفه مرة واحدة فقط لجميع مشاريعك.

```json
{
  "mcpServers": {
    "spec-workflow": {
      "type": "http",
      "url": "http://localhost:5000/mcp"
    }
  }
}
```

تعرض صفحة **الاتصال** في لوحة المعلومات إعداد كل أداة ذكاء اصطناعي بعنوانك، جاهزًا للنسخ.

يوضح دليل [الإعداد لكل أداة](docs/CLIENTS.md) مكان وضعه والأدوات التي تحتاج إلى تنسيق آخر. أعد تشغيل أداة الذكاء الاصطناعي بعد ذلك. ويشرح الدليل أيضًا الطريقة البديلة، حيث تشغّل أداة الذكاء الاصطناعي خادمًا لكل مشروع عبر stdio.

### 3. اطلب أول مواصفة

اكتب هذا إلى الوكيل:

```text
أنشئ مواصفة لإعادة تعيين كلمة المرور عبر البريد الإلكتروني
```

عندما تصبح المتطلبات جاهزة، تظهر في لوحة المعلومات. يأخذك [دليل المستخدم](docs/USER-GUIDE.md) من هذه الخطوة حتى إنجاز المهام.

## الأدلة

الأدلة التفصيلية متاحة باللغة الإنجليزية فقط.

- [دليل المستخدم](docs/USER-GUIDE.md): من أول مواصفة حتى إنجاز المهام
- [الإعداد لكل أداة](docs/CLIENTS.md)
- [تسجيل الدخول](docs/LOGIN.md): كلمة مرور، وحسابات للفريق، والدخول الموحد، وActive Directory، والوصول من أجهزة أخرى، وCloudflare Tunnel
- [الإعدادات](docs/CONFIGURATION.md): الخيارات ومتغيرات البيئة والملفات المحفوظة
- [مرجع الأدوات](docs/TOOLS-REFERENCE.md): أدوات MCP ومطالباته
- [حل المشكلات](docs/TROUBLESHOOTING.md)
- [Docker](containers/README.md)
- [التطوير](docs/DEVELOPMENT.md)
- [سجل التغييرات](CHANGELOG.md)

## المساهمة

افتح issue واتفق على التعديل قبل أن تكتب الكود. تُغلق طلبات السحب التي لا يسبقها issue متفق عليه. اقرأ [CONTRIBUTING.md](CONTRIBUTING.md) أولًا.

## الأمان

لا يمكن الوصول إلى لوحة المعلومات إلا من جهازك، وهي لا تتطلب تسجيل دخول في البداية. قبل أن تفتحها على أجهزة أخرى، [فعّل تسجيل الدخول](docs/LOGIN.md). للإبلاغ عن مشكلة أمنية، اتبع [SECURITY.md](SECURITY.md).

## الترخيص

[GPL-3.0](LICENSE)

## سجل النجوم

<a href="https://www.star-history.com/#Pimzino/spec-workflow-mcp&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
 </picture>
</a>
