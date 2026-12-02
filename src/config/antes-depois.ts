/* Antes e depois — só fotos REAIS do mesmo cliente, no mesmo ângulo e luz.
   Enquanto a lista estiver vazia, a seção não aparece no site.

   Como adicionar:
   1. Coloque as fotos em src/assets/manuh/ (ex.: antes-01.webp e depois-01.webp), de preferência 4:5 (retrato).
   2. Importe e preencha abaixo, por exemplo:

      import antes01 from "@/assets/manuh/antes-01.webp";
      import depois01 from "@/assets/manuh/depois-01.webp";

      export const antesDepois: ParAntesDepois[] = [
        {
          titulo: "Degradê e barba",
          antes: antes01,
          depois: depois01,
          altAntes: "Cliente antes do corte, cabelo crescido e barba sem contorno",
          altDepois: "O mesmo cliente depois, com degradê e barba alinhada",
        },
      ];
*/
export interface ParAntesDepois {
  titulo: string;
  antes: string;
  depois: string;
  altAntes: string;
  altDepois: string;
}

export const antesDepois: ParAntesDepois[] = [];
