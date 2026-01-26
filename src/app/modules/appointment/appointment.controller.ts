import { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "../../../shared/catchAsync";
import pick from "../../../shared/pick";
import sendResponse from "../../../shared/sendResponse";
import { IAuthUser } from "../../interfaces/common";
import { appointmentFilterableFields } from "./appointment.constant";
import { AppointmentService } from "./appointment.service";
import { JwtPayload } from "jsonwebtoken";

const createAppointment = catchAsync(async (req: Request , res: Response) => {

    const user = req.user;

    const result = await AppointmentService.createAppointment(user as any, req.body);

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: "Appointment booked successfully!",
        data: result
    })
});

const getMyAppointment = catchAsync(async (req: Request , res: Response) => {
    const user = req.user;
    const filters = pick(req.query, ['status', 'paymentStatus']);
    const options = pick(req.query, ['limit', 'page', 'sortBy', 'sortOrder']);

    const result = await AppointmentService.getMyAppointment(user as any, filters, options);

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'My Appointment retrive successfully',
        data: result.data,
        meta: result.meta,
    });
});

const getAllFromDB = catchAsync(async (req: Request, res: Response) => {
    const filters = pick(req.query, appointmentFilterableFields)
    const options = pick(req.query, ['limit', 'page', 'sortBy', 'sortOrder']);
    const result = await AppointmentService.getAllFromDB(filters, options);
    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Appointment retrieval successfully',
        meta: result.meta,
        data: result.data,
    });
});

const changeAppointmentStatus = catchAsync(async (req: Request , res: Response) => {
    const { id } = req.params;
    const { status } = req.body;
    const user = req.user;

    const result = await AppointmentService.updateAppointmentStatus(id, status, user as any);
    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Appointment status changed successfully',
        data: result
    });
});

const createAppointmentWithPayLater = catchAsync(async (req: Request , res: Response) => {
    const user = req.user;

    const result = await AppointmentService.createAppointmentWithPayLater(user as any, req.body);

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: "Appointment booked successfully! You can pay later.",
        data: result
    })
});

const initiatePayment = catchAsync(async (req: Request , res: Response) => {
    const user = req.user;
    const { id } = req.params;

    const result = await AppointmentService.initiatePaymentForAppointment(id, user as any);

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: "Payment session created successfully",
        data: result
    })
});


const getReferralOptions = catchAsync(async (req: Request, res: Response) => {
    const { id } = req.params; // Current appointment ID

    const result = await AppointmentService.getReferralOptions(id);

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: "Referral options retrieved successfully",
        data: result
    });
});

const referAppointment = catchAsync(async (req: Request, res: Response) => {
    const { id } = req.params; // Extract appointmentId from URL params
    const { doctorId, scheduleId } = req.body; // Extract selection from body
    const user = req.user; // The logged-in doctor performing the refer

    // Pass the ID and the data object to the service
    const result = await AppointmentService.updateAppointmentToRefer(
        id, 
        { doctorId, scheduleId }
    );

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Appointment referred and updated successfully',
        data: result
    });
});

export const AppointmentController = {
    createAppointment,
    getMyAppointment,
    getAllFromDB,
    changeAppointmentStatus,
    createAppointmentWithPayLater,
    initiatePayment,
    getReferralOptions,
    referAppointment
}