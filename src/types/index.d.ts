import { JwtPayload } from "jsonwebtoken";
import { IJwtPayload } from "../helpers/jwtHelpers";



declare global {
  namespace Express {
    interface Request {
      user: IJwtPayload;
    }
  }
}
