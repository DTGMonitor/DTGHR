import api from "@/lib/api";
import type {
    AnnualAfter,
    PendingLeaveRequest,
    LeaveRequest,
    LeaveRequestDetail,
    LeaveBalance,
    LeaveType,
    LeaveTypeOption,
    LeaveStatus,
} from "@/types/leave";

export interface LeaveRequestCreateData {
    leave_type: LeaveType;
    start_date: string;
    end_date: string;
    days_requested: number;
    reason?: string;
}

export interface LeaveActionData {
    note?: string;
}

export const leaveService = {
    getMyBalances(year?: number): Promise<{ data: LeaveBalance[] }> {
        return api.get("/leaves/balances", { params: year ? { year } : {} });
    },

    listMyRequests(params: {
        page?: number;
        page_size?: number;
        status?: LeaveStatus;
        leave_type?: LeaveType;
    }): Promise<{ data: { items: LeaveRequest[]; total: number; page: number; page_size: number } }> {
        return api.get("/leaves", { params });
    },

    /** The kinds of leave this person may actually ask for. */
    myTypes(): Promise<{ data: LeaveTypeOption[] }> {
        return api.get("/leaves/types");
    },

    /** The days a request would take, and the annual balance it would leave. */
    workingDays(
        start_date: string,
        end_date: string,
    ): Promise<{ data: { days: number } & Partial<AnnualAfter> }> {
        return api.get("/leaves/working-days", { params: { start_date, end_date } });
    },

    submitRequest(data: LeaveRequestCreateData): Promise<{ data: LeaveRequest }> {
        return api.post("/leaves", data);
    },

    /** One request: yours, or one you may review. */
    getRequest(id: string): Promise<{ data: LeaveRequestDetail }> {
        return api.get(`/leaves/${id}`);
    },

    /** What a pending annual request would leave, for its owner and approvers. */
    getRequestBalance(id: string): Promise<{ data: AnnualAfter }> {
        return api.get(`/leaves/${id}/balance`);
    },

    cancelRequest(id: string): Promise<{ data: LeaveRequest }> {
        return api.post(`/leaves/${id}/cancel`);
    },

    listPendingApprovals(params?: { page?: number; page_size?: number }): Promise<{
        data: { items: PendingLeaveRequest[]; total: number; page: number; page_size: number };
    }> {
        return api.get("/leaves/pending-approvals", { params });
    },

    approveRequest(id: string, data?: LeaveActionData): Promise<{ data: LeaveRequest }> {
        return api.post(`/leaves/${id}/approve`, data ?? {});
    },

    rejectRequest(id: string, data?: LeaveActionData): Promise<{ data: LeaveRequest }> {
        return api.post(`/leaves/${id}/reject`, data ?? {});
    },

    getSummary(): Promise<{ data: Record<string, Record<string, number>> }> {
        return api.get("/leaves/summary");
    },
};
