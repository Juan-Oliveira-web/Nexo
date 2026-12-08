// Estado global mínimo: quem está logado e as opções vindas do servidor.
export const state = {
  user: null,
  company: null,
  options: null,
};

export const isOwner = () => state.user?.role === "owner";
