import portrait from "@/assets/manuh/manuh-03.webp";
import beard from "@/assets/manuh/manuh-07.webp";
import look from "@/assets/manuh/manuh-02.webp";
import contour from "@/assets/manuh/manuh-05.webp";
import curls from "@/assets/manuh/manuh-06.webp";
import texture from "@/assets/manuh/manuh-08.webp";
import design from "@/assets/manuh/manuh-09.webp";
import finish from "@/assets/manuh/manuh-10.webp";
// versões de 720 px para celular (o navegador escolhe pelo tamanho da tela)
import portrait720 from "@/assets/manuh/manuh-03-720.webp";
import look720 from "@/assets/manuh/manuh-02-720.webp";
import contour720 from "@/assets/manuh/manuh-05-720.webp";
import design720 from "@/assets/manuh/manuh-09-720.webp";
import curls720 from "@/assets/manuh/manuh-06-720.webp";
import finish720 from "@/assets/manuh/manuh-10-720.webp";
// fotos novas (sessão de 21/10/2026)
import cacheado from "@/assets/manuh/nova-cacheado.webp";
import cacheado720 from "@/assets/manuh/nova-cacheado-720.webp";
import lilas from "@/assets/manuh/nova-lilas.webp";
import lilas720 from "@/assets/manuh/nova-lilas-720.webp";
import degradeBarba from "@/assets/manuh/nova-degrade-barba.webp";
import degradeBarba720 from "@/assets/manuh/nova-degrade-barba-720.webp";
import perfil from "@/assets/manuh/nova-perfil.webp";
import perfil720 from "@/assets/manuh/nova-perfil-720.webp";
import hidratacao from "@/assets/manuh/nova-hidratacao.webp";
import hidratacao720 from "@/assets/manuh/nova-hidratacao-720.webp";
// vídeos (versões leves para a web)
import heroMp4 from "@/assets/manuh/hero-corte.mp4";
import storyMp4 from "@/assets/manuh/story-corte.mp4";
import barboterapiaMp4 from "@/assets/manuh/barboterapia.mp4";

export const heroPhoto = {
  src: portrait,
  srcSet: `${portrait720} 720w, ${portrait} 1237w`,
  width: 1237,
  height: 2200,
  alt: "Corte com volume no topo e degradê lateral, em cliente de óculos escuros",
};
export const storyPhoto = {
  src: beard,
  width: 960,
  height: 1280,
  alt: "Perfil de cliente com barba desenhada e contorno definido",
};

export const galleryPhotos = [
  {
    src: look,
    alt: "Cliente com corte curto, degradê e barba alinhada",
    title: "Forma & equilíbrio",
    detail: "Corte e barba",
    width: 960,
    height: 1280,
    layout: "editorial-wide",
    framing: "photo-center",
  },
  {
    src: contour,
    alt: "Perfil de cliente com cabelo penteado para trás e barba definida",
    title: "Contornos precisos",
    detail: "Degradê e definição",
    width: 960,
    height: 1280,
    layout: "editorial-offset",
    framing: "photo-center",
  },
  {
    src: curls,
    alt: "Perfil de corte em cabelo cacheado com lateral em degradê",
    title: "Textura natural",
    detail: "Cachos e proporção",
    width: 720,
    height: 1280,
    layout: "editorial-detail-left",
    framing: "photo-bottom",
  },
  {
    src: design,
    alt: "Detalhe de cabelo cacheado com desenho na lateral",
    title: "Uma linha de expressão",
    detail: "Desenho e acabamento",
    width: 960,
    height: 1280,
    layout: "editorial-detail-right",
    framing: "photo-bottom",
  },
  {
    src: texture,
    alt: "Perfil de cliente com cabelo de comprimento médio e barba curta",
    title: "Movimento próprio",
    detail: "Comprimento e textura",
    width: 720,
    height: 1280,
    layout: "editorial-wide",
    framing: "photo-bottom",
  },
  {
    src: finish,
    alt: "Cliente com cabelo curto e barba com contornos alinhados",
    title: "O último detalhe",
    detail: "Corte e contorno",
    width: 960,
    height: 1280,
    layout: "editorial-offset",
    framing: "photo-bottom",
  },
];
export const portfolioStories = [
  {
    src: contour,
    width: 960,
    height: 1280,
    alt: "Perfil de cliente com cabelo penteado para trás e barba definida",
    title: "A precisão está nos detalhes",
    text: "Contornos definidos, cabelo alinhado e barba bem estruturada. Uma composição visual em que o acabamento ganha protagonismo.",
    tags: ["Contorno", "Definição", "Acabamento"],
    layout: "story-lead",
    position: "50% 38%",
  },
  {
    src: curls,
    width: 720,
    height: 1280,
    alt: "Perfil de corte em cabelo cacheado com lateral em degradê",
    title: "Textura com personalidade",
    text: "Cachos naturais e laterais em degradê criam contraste e valorizam o formato do cabelo. Textura e proporção trabalham juntas para construir o visual.",
    tags: ["Cachos", "Degradê", "Textura"],
    layout: "story-reverse",
    position: "50% 42%",
  },
  {
    src: texture,
    width: 720,
    height: 1280,
    alt: "Perfil de cliente com cabelo de comprimento médio e barba curta",
    title: "O equilíbrio do movimento",
    text: "Comprimento médio, textura aparente e barba curta compõem um visual que valoriza o movimento dos fios sem perder a definição.",
    tags: ["Comprimento", "Movimento", "Proporção"],
    layout: "story-tall",
    position: "50% 45%",
  },
  {
    src: finish,
    width: 960,
    height: 1280,
    alt: "Cliente com cabelo curto e barba com contornos alinhados",
    title: "O acabamento faz a diferença",
    text: "Cabelo curto e contornos alinhados mostram como os detalhes influenciam a leitura do corte e reforçam a aparência de um visual bem cuidado.",
    tags: ["Cabelo curto", "Barba", "Contorno"],
    layout: "story-close",
    position: "50% 48%",
  },
  {
    src: cacheado,
    srcSet: `${cacheado720} 720w, ${cacheado} 960w`,
    width: 960,
    height: 1280,
    alt: "Cliente com cabelo cacheado, degradê na lateral e roupa preta, em fundo cinza",
    title: "Cacho com definição",
    text: "Cabelo cacheado com volume controlado e lateral em degradê. A forma respeita o movimento natural do fio.",
    tags: ["Cacheado", "Degradê", "Volume"],
    layout: "story-reverse",
    position: "50% 40%",
  },
  {
    src: lilas,
    srcSet: `${lilas720} 720w, ${lilas} 960w`,
    width: 960,
    height: 1280,
    alt: "Cliente de óculos escuros e camiseta bege, com degradê e bigode alinhado, em fundo lilás",
    title: "Estilo que aparece",
    text: "Degradê limpo e barba bem alinhada. Um visual pensado para combinar com o estilo de quem gosta de atenção.",
    tags: ["Degradê", "Barba", "Estilo"],
    layout: "story-close",
    position: "50% 35%",
  },
  {
    src: degradeBarba,
    srcSet: `${degradeBarba720} 720w, ${degradeBarba} 960w`,
    width: 960,
    height: 1280,
    alt: "Perfil de cliente com degradê baixo e barba desenhada, em fundo escuro",
    title: "Degradê que define o rosto",
    text: "Transição limpa do degradê até a barba. Acabamento preciso nas laterais e na nuca.",
    tags: ["Degradê", "Barba", "Nuca"],
    layout: "story-lead",
    position: "50% 40%",
  },
  {
    src: perfil,
    srcSet: `${perfil720} 720w, ${perfil} 960w`,
    width: 960,
    height: 1280,
    alt: "Perfil de cliente com cabelo curto, degradê e barba aparada, em fundo escuro",
    title: "Perfil com contorno limpo",
    text: "Linha da barba e nuca alinhadas, com o degradê em tom escuro. Um perfil que se destaca.",
    tags: ["Perfil", "Contorno", "Barba"],
    layout: "story-tall",
    position: "50% 38%",
  },
  {
    src: hidratacao,
    srcSet: `${hidratacao720} 720w, ${hidratacao} 960w`,
    width: 960,
    height: 1280,
    alt: "Cliente com cabelo cacheado recebendo máscara de hidratação capilar no salão",
    title: "O cuidado depois do corte",
    text: "A máscara de hidratação faz parte do atendimento. O cabelo fica mais hidratado e mais fácil de modelar.",
    tags: ["Hidratação", "Cuidado", "Cachos"],
    layout: "story-reverse",
    position: "50% 45%",
  },
];

/** Fotos que acompanham o mouse na lista de serviços (na ordem dos serviços). */
export const servicePhotos = [
  { src: look, alt: "", position: "50% 40%" },
  { src: curls, alt: "", position: "50% 45%" },
  { src: beard, alt: "", position: "50% 40%" },
  { src: finish, alt: "", position: "50% 48%" },
  { src: design, alt: "", position: "50% 50%" },
];

/** "O ritual" — etapas mostradas na seção fixa que acompanha a rolagem. */
export const ritual = [
  {
    src: look,
    srcSet: `${look720} 720w, ${look} 960w`,
    alt: "Cliente com corte curto, degradê e barba alinhada",
    position: "50% 35%",
    titulo: "Leitura",
    texto:
      "Antes da máquina, o olhar: formato do rosto, textura dos fios e o que você quer expressar.",
  },
  {
    src: contour,
    srcSet: `${contour720} 720w, ${contour} 960w`,
    alt: "Perfil de cliente com cabelo penteado para trás e barba definida",
    position: "50% 38%",
    titulo: "Contorno",
    texto: "As linhas que desenham o perfil. Testa, têmpora e barba no mesmo traço.",
  },
  {
    src: design,
    srcSet: `${design720} 720w, ${design} 960w`,
    alt: "Detalhe de cabelo cacheado com desenho na lateral",
    position: "50% 50%",
    titulo: "Degradê",
    texto: "Da pele ao volume, a transição que dá profundidade ao corte.",
  },
  {
    src: curls,
    srcSet: `${curls720} 720w`,
    alt: "Perfil de corte em cabelo cacheado com lateral em degradê",
    position: "50% 42%",
    titulo: "Textura",
    texto: "O volume encontra o seu lugar, sem perder o movimento natural.",
  },
  {
    src: finish,
    srcSet: `${finish720} 720w, ${finish} 960w`,
    alt: "Cliente com cabelo curto e barba com contornos alinhados",
    position: "50% 45%",
    titulo: "Acabamento",
    texto: "Nuca, navalha e o último detalhe. A assinatura que fica.",
  },
];

/** Vídeo de um corte do início ao fim (opcional). Quando existir, "O ritual" passa a mostrar o vídeo
 *  avançando quadro a quadro com a rolagem. Coloque o arquivo em src/assets/manuh/ritual.mp4 e troque por:
 *    import ritualMp4 from "@/assets/manuh/ritual.mp4";  export const ritualVideo: string | null = ritualMp4;
 *  Para a rolagem ficar lisa, exporte com um quadro-chave por quadro (veja SISTEMA.md). */
export const ritualVideo: string | null = null;

/** Vídeo de abertura da home (muted, em loop), sobre a foto de abertura. Mantém a foto como imagem de apoio. */
export const heroVideo: string | null = heroMp4;
/** Vídeo de apoio da seção "A história" (muted, em loop). A foto continua como imagem de apoio. */
export const storyVideo: string | null = storyMp4;
/** Vídeo vertical (9:16) da barboterapia, mostrado na seção de Serviços. */
export const barboterapiaVideo: string | null = barboterapiaMp4;
