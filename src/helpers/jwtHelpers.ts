import jwt, { JwtPayload, Secret, SignOptions } from "jsonwebtoken";

export interface IJwtPayload {
  userId: string;
  role: string;
  email?: string;
}


const generateToken = (
  payload: IJwtPayload,
  secret: Secret,
  expiresIn: string
): string => {
  return jwt.sign(payload, secret, {
    algorithm: "HS256",
    expiresIn,
  } as SignOptions);
};

const verifyToken = (token: string, secret: Secret): IJwtPayload & JwtPayload => {
  return jwt.verify(token, secret) as IJwtPayload & JwtPayload;
};

export const jwtHelpers = {
  generateToken,
  verifyToken,
};
