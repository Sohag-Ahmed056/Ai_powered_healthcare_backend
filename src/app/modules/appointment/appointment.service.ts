import { AppointmentStatus, NotificationType, PaymentStatus, Prisma, UserRole } from "@prisma/client";
import httpStatus from "http-status";
import { v4 as uuidv4 } from 'uuid';
import { paginationHelper } from "../../../helpers/paginationHelper";
import { stripe } from "../../../helpers/stripe";
import prisma from "../../../shared/prisma";
import ApiError from "../../errors/ApiError";
import { IAuthUser } from "../../interfaces/common";
import { IPaginationOptions } from "../../interfaces/pagination";
import { NotificationService,  } from "../notification/notification.service";


const createAppointment = async (user: any, payload: any) => {
    const patientData = await prisma.patient.findUniqueOrThrow({
        where: {
            email: user?.email
        }
    });

    const doctorData = await prisma.doctor.findUniqueOrThrow({
        where: {
            id: payload.doctorId,
            isDeleted: false
        }
    });

    await prisma.doctorSchedules.findFirstOrThrow({
        where: {
            doctorId: doctorData.id,
            scheduleId: payload.scheduleId,
            isBooked: false
        }
    });

    const videoCallingId = uuidv4();

    const result = await prisma.$transaction(async (tnx) => {
        const appointmentData = await tnx.appointment.create({
            data: {
                patientId: patientData.id,
                doctorId: doctorData.id,
                scheduleId: payload.scheduleId,
                videoCallingId
            },
            include: {
                doctor: true,
                patient: true,
                schedule: true
            }
        })

        await tnx.doctorSchedules.update({
            where: {
                doctorId_scheduleId: {
                    doctorId: doctorData.id,
                    scheduleId: payload.scheduleId
                }
            },
            data: {
                isBooked: true
            }
        })

        const transactionId = uuidv4();

        const paymentData = await tnx.payment.create({
            data: {
                appointmentId: appointmentData.id,
                amount: doctorData.appointmentFee,
                transactionId
            }
        })

        const session = await stripe.checkout.sessions.create({
            payment_method_types: ["card"],
            mode: "payment",
            customer_email: user?.email || '',
            line_items: [
                {
                    price_data: {
                        currency: "bdt",
                        product_data: {
                            name: `Appointment with ${doctorData.name}`,
                        },
                        unit_amount: doctorData.appointmentFee * 100,
                    },
                    quantity: 1,
                },
            ],
            metadata: {
                appointmentId: appointmentData.id,
                paymentId: paymentData.id
            },
            success_url: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/payment/success`,
            cancel_url: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/dashboard/my-appointments`,
        });

        return { appointment: appointmentData, paymentUrl: session.url };
    })

    await NotificationService.emitNotification(
    [result.appointment.doctorId, result.appointment.patientId],
    {
      type: NotificationType.APPOINTMENT_CREATED,
      title: "New Appointment Booked",
      message: `Appointment scheduled for ${new Date(
        result.appointment.schedule.startDateTime
      ).toLocaleString()}`,
      priority: "HIGH",
      actionUrl: `/dashboard/my-appointments`,
      data: {
        appointmentId: result.appointment.id,
      },
    }
  );

  // Notify admins
  await NotificationService.emitToRole("ADMIN", {
    type: NotificationType.APPOINTMENT_CREATED,
    title: "New Appointment",
    message: `${result.appointment.patient.name} booked with Dr. ${result.appointment.doctor.name}`,
    priority: "MEDIUM",
    actionUrl: `/admin/dashboard/appointments-management`,
  });


    return result;
};

const getMyAppointment = async (user: any, filters: any, options: IPaginationOptions) => {
    const { page, limit, skip, sortBy, sortOrder } = paginationHelper.calculatePagination(options);
    const { ...filterData } = filters;

    const andConditions: Prisma.AppointmentWhereInput[] = [];

    if (user?.role === UserRole.PATIENT) {
        andConditions.push({
            patient: {
                email: user?.email
            }
        })
    }
    else if (user?.role === UserRole.DOCTOR) {
        andConditions.push({
            doctor: {
                email: user?.email
            }
        })
    }

    if (Object.keys(filterData).length > 0) {
        const filterConditions = Object.keys(filterData).map(key => ({
            [key]: {
                equals: (filterData as any)[key]
            }
        }))

        andConditions.push(...filterConditions)
    }

    const whereConditions: Prisma.AppointmentWhereInput = andConditions.length > 0 ? { AND: andConditions } : {};

    const result = await prisma.appointment.findMany({
        where: whereConditions,
        skip,
        take: limit,
        orderBy: {
            [sortBy]: sortOrder
        },
        include: user?.role === UserRole.DOCTOR ?
            {
                patient: true,
                schedule: true,
                prescription: true,
                review: true,
                payment: true,
                doctor: {
                    include: {
                        doctorSpecialties: {
                            include: {
                                specialities: true
                            }
                        }
                    }
                }
            } : {
                doctor: {
                    include: {
                        doctorSpecialties: {
                            include: {
                                specialities: true
                            }
                        }
                    }
                },
                schedule: true,
                prescription: true,
                review: true,
                payment: true,
                patient: true
            }
    });

    const total = await prisma.appointment.count({
        where: whereConditions
    });

    return {
        meta: {
            total,
            limit,
            page
        },
        data: result
    }

}

// task get all data from db (appointment data) - admin


const updateAppointmentStatus = async (appointmentId: string, status: AppointmentStatus, user: any) => {
    const appointmentData = await prisma.appointment.findUniqueOrThrow({
        where: {
            id: appointmentId
        },
        include: {
            doctor: true
        }
    });

    if (user?.role === UserRole.DOCTOR) {
        if (!(user?.email === appointmentData.doctor.email))
            throw new ApiError(httpStatus.BAD_REQUEST, "This is not your appointment")
    }

    return await prisma.appointment.update({
        where: {
            id: appointmentId
        },
        data: {
            status
        }
    })

}

const getAllFromDB = async (
    filters: any,
    options: IPaginationOptions
) => {
    const { limit, page, skip } = paginationHelper.calculatePagination(options);
    const { patientEmail, doctorEmail, ...filterData } = filters;
    const andConditions = [];

    if (patientEmail) {
        andConditions.push({
            patient: {
                email: patientEmail
            }
        })
    }
    else if (doctorEmail) {
        andConditions.push({
            doctor: {
                email: doctorEmail
            }
        })
    }

    if (Object.keys(filterData).length > 0) {
        andConditions.push({
            AND: Object.keys(filterData).map((key) => {
                return {
                    [key]: {
                        equals: (filterData as any)[key]
                    }
                };
            })
        });
    }

    // console.dir(andConditions, { depth: Infinity })
    const whereConditions: Prisma.AppointmentWhereInput =
        andConditions.length > 0 ? { AND: andConditions } : {};

    const result = await prisma.appointment.findMany({
        where: whereConditions,
        skip,
        take: limit,
        orderBy:
            options.sortBy && options.sortOrder
                ? { [options.sortBy]: options.sortOrder }
                : {
                    createdAt: 'desc',
                },
        include: {
            doctor: {
                include: {
                    doctorSpecialties: {
                        include: {
                            specialities: true
                        }
                    }
                }
            },
            patient: true,
            schedule: true,
            prescription: true,
            review: true,
            payment: true
        }
    });
    const total = await prisma.appointment.count({
        where: whereConditions
    });

    return {
        meta: {
            total,
            page,
            limit,
        },
        data: result,
    };
};

const cancelUnpaidAppointments = async () => {
    const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000);

    const unPaidAppointments = await prisma.appointment.findMany({
        where: {
            createdAt: {
                lte: thirtyMinAgo
            },
            paymentStatus: PaymentStatus.UNPAID
        }
    })

    const appointmentIdsToCancel = unPaidAppointments.map(appointment => appointment.id);

    await prisma.$transaction(async (tnx) => {
        // Update appointments to CANCELED status instead of deleting
        await tnx.appointment.updateMany({
            where: {
                id: {
                    in: appointmentIdsToCancel
                }
            },
            data: {
                status: AppointmentStatus.CANCELED
            }
        })

        // Delete associated payments
        await tnx.payment.deleteMany({
            where: {
                appointmentId: {
                    in: appointmentIdsToCancel
                }
            }
        })

        // Free up doctor schedules
        for (const unPaidAppointment of unPaidAppointments) {
            await tnx.doctorSchedules.update({
                where: {
                    doctorId_scheduleId: {
                        doctorId: unPaidAppointment.doctorId,
                        scheduleId: unPaidAppointment.scheduleId
                    }
                },
                data: {
                    isBooked: false
                }
            })
        }
    })
}

const createAppointmentWithPayLater = async (user: any, payload: any) => {
    const patientData = await prisma.patient.findUniqueOrThrow({
        where: {
            email: user?.email
        }
    });

    const doctorData = await prisma.doctor.findUniqueOrThrow({
        where: {
            id: payload.doctorId,
            isDeleted: false
        }
    });

    await prisma.doctorSchedules.findFirstOrThrow({
        where: {
            doctorId: doctorData.id,
            scheduleId: payload.scheduleId,
            isBooked: false
        }
    });

    const videoCallingId = uuidv4();

    const result = await prisma.$transaction(async (tnx) => {
        const appointmentData = await tnx.appointment.create({
            data: {
                patientId: patientData.id,
                doctorId: doctorData.id,
                scheduleId: payload.scheduleId,
                videoCallingId
            },
            include: {
                patient: true,
                doctor: true,
                schedule: true
            }
        })

        await tnx.doctorSchedules.update({
            where: {
                doctorId_scheduleId: {
                    doctorId: doctorData.id,
                    scheduleId: payload.scheduleId
                }
            },
            data: {
                isBooked: true
            }
        })

        const transactionId = uuidv4();

        await tnx.payment.create({
            data: {
                appointmentId: appointmentData.id,
                amount: doctorData.appointmentFee,
                transactionId
            }
        })

        return appointmentData;
    })

    return result;
};

const initiatePaymentForAppointment = async (appointmentId: string, user: any) => {
    const patientData = await prisma.patient.findUniqueOrThrow({
        where: {
            email: user?.email
        }
    });

    const appointment = await prisma.appointment.findUnique({
        where: {
            id: appointmentId,
            patientId: patientData.id
        },
        include: {
            payment: true,
            doctor: true
        }
    });

    if (!appointment) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Appointment not found or unauthorized");
    }

    if (appointment.paymentStatus !== PaymentStatus.UNPAID) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Payment already completed for this appointment");
    }

    if (appointment.status === AppointmentStatus.CANCELED) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Cannot pay for cancelled appointment");
    }

    // Create Stripe checkout session
    const session = await stripe.checkout.sessions.create({
        payment_method_types: ["card"],
        mode: "payment",
        customer_email: user?.email || '',
        line_items: [
            {
                price_data: {
                    currency: "bdt",
                    product_data: {
                        name: `Appointment with ${appointment.doctor.name}`,
                    },
                    unit_amount: appointment.payment!.amount * 100,
                },
                quantity: 1,
            },
        ],
        metadata: {
            appointmentId: appointment.id,
            paymentId: appointment.payment!.id
        },
        success_url: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/payment/success`,
        cancel_url: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/dashboard/my-appointments`,
    });

    return { paymentUrl: session.url };
};

const getReferralOptions = async (appointmentId: string) => {
    const appointment = await prisma.appointment.findUniqueOrThrow({
        where: { id: appointmentId },
        include: {
            doctor: {
                include: {
                    doctorSpecialties: { include: { specialities: true } }
                }
            }
        }
    });

    const specialtyIds = appointment.doctor.doctorSpecialties.map(s => s.specialitiesId);

    // Find doctors with the SAME specialty
    const suggestedDoctors = await prisma.doctor.findMany({
        where: {
            doctorSpecialties: {
                some: { specialitiesId: { in: specialtyIds } }
            },
            id: { not: appointment.doctorId },
            isDeleted: false // Ensure doctor is active
        },
        // We include name and profile photo for the Select Dropdown
        select: {
            id: true,
            name: true,
            profilePhoto: true,
            appointmentFee: true,
            designation: true
        }
    });

    return {
        // Return titles for the UI labels
        specialties: appointment.doctor.doctorSpecialties.map(s => s.specialities.title),
        originalFee: appointment.doctor.appointmentFee,
        suggestedDoctors
    };
};

const updateAppointmentToRefer = async (
    appointmentId: string, 
    payload: { doctorId: string; scheduleId: string }
) => {
    // 1. Check if the schedule exists and belongs to the targeted doctor
    const schedule = await prisma.doctorSchedules.findFirst({
        where: {
            scheduleId: payload.scheduleId,
            doctorId: payload.doctorId,
            isBooked: false // Important: Ensure it hasn't been taken in the last few seconds
        }
    });

    if (!schedule) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Selected schedule is invalid or already booked.");
    }

    // 2. Perform the update in a transaction to ensure schedule is marked as booked
    return await prisma.$transaction(async (tx) => {
        // Update the appointment
        const updatedAppointment = await tx.appointment.update({
            where: { id: appointmentId },
            data: {
                doctorId: payload.doctorId,
                scheduleId: payload.scheduleId,
                status: AppointmentStatus.SCHEDULED 
            }
        });

        // Mark the new schedule as booked
        await tx.doctorSchedules.update({
            where: {
                doctorId_scheduleId: {
                    doctorId: payload.doctorId,
                    scheduleId: payload.scheduleId
                }
            },
            data: {
                isBooked: true,
                appointmentId: appointmentId
            }
        });

        return updatedAppointment;
    });
}

export const AppointmentService = {
    createAppointment,
    getMyAppointment,
    updateAppointmentStatus,
    getAllFromDB,
    cancelUnpaidAppointments,
    createAppointmentWithPayLater,
    initiatePaymentForAppointment,
    getReferralOptions,
    updateAppointmentToRefer
};