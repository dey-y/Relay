/**
 * Contenido editorial del portfolio de Mateo Soler.
 * Mantener este módulo libre de dependencias para que el sitio pueda abrirse
 * directamente como una página estática.
 */
export const PORTFOLIO_DATA = {
  profile: {
    name: 'Mateo Soler',
    role: 'Ingeniero de Producto & Arquitecto Frontend',
    location: 'Barcelona · trabajando en remoto',
    availability: 'Disponible para proyectos seleccionados',
    intro: 'Diseño productos digitales que convierten problemas complejos en experiencias claras, rápidas y humanas.',
    bio: 'Trabajo entre la estrategia, el código y el detalle visual para ayudar a equipos ambiciosos a lanzar productos que la gente quiere usar.',
    email: 'hola@mateosoler.dev',
    social: {
      linkedin: 'https://www.linkedin.com/',
      github: 'https://github.com/'
    }
  },
  metrics: [
    { value: '12+', label: 'productos lanzados' },
    { value: '8 años', label: 'diseñando y construyendo' },
    { value: '94%', label: 'de retención en el último producto' }
  ],
  projects: [
    {
      id: 'nora-health', title: 'Nora Health', category: 'Producto digital', year: '2024',
      summary: 'Una plataforma de acompañamiento médico que devuelve contexto y control a cada paciente.',
      tags: ['Estrategia', 'UX/UI', 'Frontend'], color: 'coral',
      role: 'Lead Product Engineer', outcome: '−38% de abandono en el onboarding',
      challenge: 'Nora necesitaba convertir un proceso clínico largo y ansiógeno en una experiencia que las personas pudieran entender y completar sin ayuda.',
      approach: 'Mapeamos el recorrido con pacientes y profesionales, diseñamos un sistema de lenguaje claro y construimos un flujo progresivo con feedback visible en cada paso.',
      result: 'El nuevo onboarding redujo el tiempo de alta a 6 minutos y elevó la activación del 51% al 79% en ocho semanas.'
    },
    {
      id: 'atlas-finance', title: 'Atlas Finance', category: 'Fintech', year: '2023',
      summary: 'La consola financiera para que equipos pequeños tomen decisiones grandes con datos reales.',
      tags: ['Producto', 'Design system', 'React'], color: 'blue',
      role: 'Product Engineer', outcome: '+42% de usuarios activos semanales',
      challenge: 'Los datos estaban repartidos entre hojas de cálculo y paneles que nadie consultaba. El reto era mostrar la señal sin añadir ruido.',
      approach: 'Creamos un modelo mental compartido para métricas, alertas y escenarios; luego lo llevamos a un sistema visual modular y accesible.',
      result: 'Atlas pasó de ser una herramienta de reporting a formar parte de la rutina semanal de más de 2.000 equipos.'
    },
    {
      id: 'lumen-studio', title: 'Lumen Studio', category: 'Marca & web', year: '2023',
      summary: 'Una identidad digital editorial para un estudio que convierte ideas en espacios.',
      tags: ['Dirección creativa', 'Web', 'Motion'], color: 'violet',
      role: 'Creative Technologist', outcome: '3× más solicitudes cualificadas',
      challenge: 'El estudio tenía trabajos excelentes, pero su web no transmitía su criterio ni ayudaba a los clientes adecuados a reconocerse en él.',
      approach: 'Tradujimos su proceso en una narrativa visual flexible, con casos de estudio como protagonistas y un lenguaje de movimiento sutil.',
      result: 'La nueva web aumentó la conversión de contacto y acortó las conversaciones comerciales al explicar mejor el valor del estudio.'
    },
    {
      id: 'orbita-education', title: 'Órbita', category: 'EdTech', year: '2022',
      summary: 'Aprendizaje práctico para personas que quieren cambiar de profesión sin empezar de cero.',
      tags: ['Investigación', 'UX', 'Svelte'], color: 'green',
      role: 'Design Engineer', outcome: '+26 puntos en satisfacción',
      challenge: 'Los alumnos abandonaban al perderse entre contenidos y no ver un camino claro hacia su objetivo profesional.',
      approach: 'Construimos rutas adaptativas, sesiones de práctica y una capa de progreso que celebra pequeñas victorias sin convertir el aprendizaje en una competición.',
      result: 'La finalización de itinerarios creció un 31% y la plataforma alcanzó una valoración media de 4,8/5.'
    },
    {
      id: 'casa-comun', title: 'Casa Común', category: 'Impacto social', year: '2022',
      summary: 'Herramientas para que los barrios coordinen cuidados, recursos y tiempo.',
      tags: ['Servicio', 'Prototipo', 'Comunidad'], color: 'yellow',
      role: 'Product Designer & Engineer', outcome: '640 personas conectadas',
      challenge: 'Las redes vecinales ya existían, pero la información se perdía entre grupos y la participación recaía siempre en las mismas personas.',
      approach: 'Diseñamos alrededor de la confianza: perfiles mínimos, necesidades concretas y una agenda común que hace visible el trabajo invisible.',
      result: 'El piloto conectó seis barrios y permitió coordinar más de 1.800 intercambios de ayuda en su primer año.'
    },
    {
      id: 'marea-climate', title: 'Marea Climate', category: 'Climate tech', year: '2021',
      summary: 'Visualización de datos climáticos para decidir dónde actuar primero.',
      tags: ['Datos', 'Prototipado', 'Frontend'], color: 'teal',
      role: 'Frontend Architect', outcome: '5 países en el piloto',
      challenge: 'Los equipos de impacto necesitaban comparar escenarios climáticos sin tener que interpretar gráficos técnicos incompletos.',
      approach: 'Creamos una gramática visual para incertidumbre, escala y tiempo, con componentes que explican el dato justo cuando hace falta.',
      result: 'Marea se convirtió en la base de planificación de cinco organizaciones y aceleró sus decisiones de priorización.'
    }
  ],
  experience: [
    { period: '2022 — ahora', company: 'Estudio Soler', role: 'Product Engineer & Founder', description: 'Acompaño a equipos de producto desde la primera hipótesis hasta una interfaz que puede crecer.' },
    { period: '2019 — 2022', company: 'Northstar Labs', role: 'Senior Frontend Engineer', description: 'Construí sistemas de diseño y experiencias de datos para productos B2B usados en 12 países.' },
    { period: '2017 — 2019', company: 'Taller Nómada', role: 'UX Engineer', description: 'Conecté investigación, prototipos y código en proyectos digitales para cultura, educación y ciudad.' }
  ],
  skills: [
    { title: 'Pensamiento de producto', items: ['Estrategia', 'Research', 'Roadmaps', 'Métricas'] },
    { title: 'Diseño de interfaces', items: ['UX/UI', 'Design systems', 'Prototipado', 'Accesibilidad'] },
    { title: 'Ingeniería frontend', items: ['TypeScript', 'Svelte', 'React', 'Arquitectura web'] },
    { title: 'Forma de trabajar', items: ['Colaboración', 'Documentación', 'Mentoría', 'Iteración'] }
  ],
  testimonials: [
    { quote: 'Mateo tiene el raro talento de ver el producto completo sin perder de vista el píxel que hace que una experiencia se sienta bien.', author: 'Clara Vives', role: 'VP Product, Nora Health' },
    { quote: 'Convirtió una conversación llena de incertidumbre en un sistema que todo el equipo podía entender y mejorar.', author: 'Álvaro Ruiz', role: 'Founder, Atlas Finance' },
    { quote: 'No entrega pantallas: deja al equipo con mejores preguntas, mejores herramientas y un producto mucho más claro.', author: 'Marta Prats', role: 'Directora, Taller Nómada' }
  ]
};
