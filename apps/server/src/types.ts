export interface AuthVariables {
  userId: string;
  tokenHash: string;
}

export interface AppEnv {
  Variables: AuthVariables;
}
