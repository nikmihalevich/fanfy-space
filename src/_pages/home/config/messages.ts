import type { Catalog } from '@/shared/lib/i18n';

export const homeCopy = {
  stage: [
    'Закрытый тестовый стенд. Редактор — демо без сохранения в базу. История хранится только в этой вкладке и может потеряться после её закрытия. Для важных текстов сохраняйте отдельную копию. Вход и ИИ выключены. Версия:',
    'Private test stage. The editor is a demo without database storage. Your story is stored only in this tab and may be lost after you close it. Keep a separate copy of important text. Sign-in and AI are disabled. Version:',
    'Entorno privado de pruebas. El editor es una demo sin guardar en la base de datos. La historia se guarda solo en esta pestaña y puede perderse al cerrarla. Guarda una copia aparte de los textos importantes. Acceso e IA desactivados. Versión:',
    'Ambiente privado de testes. O editor é uma demo sem salvar no banco de dados. A história fica apenas nesta aba e pode ser perdida ao fechá-la. Guarde uma cópia separada dos textos importantes. Login e IA desativados. Versão:',
  ],
  foundation: [
    'Техническая основа нового фронтенда',
    'Foundation of the new frontend',
    'Base del nuevo frontend',
    'Base do novo frontend',
  ],
  title: [
    'Постепенно собираем приложение',
    'Building the app step by step',
    'Construyendo la aplicación paso a paso',
    'Construindo o aplicativo passo a passo',
  ],
  hint: [
    'Каталог и читалка уже доступны. Это ещё не готовый сайт и не новый дизайн: создание без ИИ доступно с локальной сессией; настоящий вход и генерация будут перенесены отдельно.',
    'The library and reader are available. This is still a work in progress: creation without AI uses a local session; real sign-in and generation come later.',
    'La biblioteca y la lectura están disponibles. El sitio sigue en desarrollo: crear sin IA requiere una sesión local; el acceso real y la generación llegarán después.',
    'A biblioteca e a leitura estão disponíveis. O site segue em desenvolvimento: criar sem IA usa uma sessão local; o login real e a geração virão depois.',
  ],
  read: ['Читать фанфики', 'Read fanfiction', 'Leer fanfics', 'Ler fanfics'],
  isolation: [
    'Сейчас страница работает без backend, авторизации и внешних ИИ-сервисов. Исходная версия приложения не изменена.',
    'This page works without a backend, authentication or external AI services. The original app is unchanged.',
    'Esta página funciona sin backend, autenticación ni servicios externos de IA. La aplicación original no cambia.',
    'Esta página funciona sem backend, autenticação ou serviços externos de IA. O aplicativo original não foi alterado.',
  ],
  kit: [
    'Витрина UI kit',
    'UI kit showcase',
    'Muestra del UI kit',
    'Vitrine do UI kit',
  ],
} satisfies Catalog;
