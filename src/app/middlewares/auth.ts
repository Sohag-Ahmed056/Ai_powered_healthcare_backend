// import { NextFunction, Request, Response } from "express";
// import httpStatus from "http-status";
// import { Secret } from "jsonwebtoken";
// import config from "../../config";
// import { jwtHelpers } from "../../helpers/jwtHelpers";
// import ApiError from "../errors/ApiError";


// const auth = (...roles: string[]) => {
//     return async (req: Request , res: Response, next: NextFunction) => {
//         try {
//             const token = req.headers.authorization || req.cookies.accessToken;
//             console.log({ token }, "from auth guard");

//             if (!token) {
//                 throw new ApiError(httpStatus.UNAUTHORIZED, "You are not authorized!")
//             }

//             const verifiedUser = jwtHelpers.verifyToken(token, config.jwt.jwt_secret as Secret)

//             req.user = verifiedUser;

//             if (roles.length && !roles.includes(verifiedUser.role)) {
//                 throw new ApiError(httpStatus.FORBIDDEN, "Forbidden!")
//             }
//             next()
//         }
//         catch (err) {
//             next(err)
//         }
//     }
// };

// export default auth;

import { NextFunction, Request, Response } from "express";

import { JwtPayload, Secret } from "jsonwebtoken";
import ApiError from "../errors/ApiError";
import { jwtHelpers } from "../../helpers/jwtHelpers";
import config from "../../config";
interface AuthUser extends JwtPayload {
  userId: string;
  role: string;
  email?: string;
}
const auth = (...roles: string[]) => {
    return async (req: Request , res: Response, next: NextFunction) => {
        console.log("cookies", req.cookies);
        try {
            const token =   req.cookies.accessToken;
            
            if (!token) {
                throw new ApiError(401, "You are not authorized!")
            }

           const verifiedUser = jwtHelpers.verifyToken(
        token,
        config.jwt.jwt_secret as Secret
      ) as AuthUser;

                req.user = verifiedUser;
                console.log(verifiedUser);

            if (roles.length && !roles.includes(verifiedUser.role)) {
                throw new ApiError(404, "You are not in the required role!")
            }

            next();
        }
        catch (err) {
            next(err)
        }
    }
}

export default auth;