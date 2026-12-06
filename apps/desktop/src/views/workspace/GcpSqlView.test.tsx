// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/lib/theme";
import { normaliseWorkspaceSnapshot } from "@/lib/workspace-snapshot";
import type { GcpSqlDatabasesResult } from "@/types/backend";
import GcpSqlView from "./GcpSqlView";

const workspace=normaliseWorkspaceSnapshot({gcpSqlInstances:[
  {name:"alpha",projectId:"demo",databaseVersion:"POSTGRES_17",state:"RUNNABLE",region:"europe-west1",tier:"db-custom-2-7680",availabilityType:"REGIONAL",diskSizeGb:"20",storageAutoResize:false},
  {name:"beta",projectId:"demo",databaseVersion:"SQLSERVER_2022_STANDARD",state:"RUNNABLE",region:"us-central1",tier:"db-custom-2-7680",availabilityType:"ZONAL"},
],gcpInventory:{sql:{loaded:true}}});
const response=(instanceName:string,database="应用数据库"):GcpSqlDatabasesResult=>({instanceName,databases:[{name:database,charset:"UTF8",collation:"en_US.UTF8"}]});
function setup(onListDatabases=vi.fn(async(name:string)=>response(name))){const onRefresh=vi.fn();const view=render(<ThemeProvider><GcpSqlView workspace={workspace} onRefresh={onRefresh} onListDatabases={onListDatabases}/></ThemeProvider>);return{...view,onListDatabases,onRefresh};}

describe("GcpSqlView",()=>{
  it("loads databases only after selection and filters engine metadata",async()=>{
    const {onListDatabases}=setup();expect(onListDatabases).not.toHaveBeenCalled();expect(screen.getByText("20 GB")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Filter Cloud SQL instances"),{target:{value:"SQLSERVER"}});expect(screen.queryByText("alpha")).not.toBeInTheDocument();fireEvent.click(screen.getByText("beta"));await screen.findByText("应用数据库");expect(onListDatabases).toHaveBeenCalledExactlyOnceWith("beta");
  });
  it("discards a late response from the previous instance",async()=>{
    let finish!:(value:GcpSqlDatabasesResult)=>void;setup(vi.fn((name:string)=>name==="alpha"?new Promise<GcpSqlDatabasesResult>((resolve)=>{finish=resolve;}):Promise.resolve(response(name,"new-database"))));
    fireEvent.click(screen.getByText("alpha"));fireEvent.click(screen.getByText("beta"));await screen.findByText("new-database");await act(async()=>{finish(response("alpha","old-database"));});expect(screen.queryByText("old-database")).not.toBeInTheDocument();
  });
  it("keeps failures distinct from empty results and allows retry",async()=>{
    const load=vi.fn().mockRejectedValueOnce(new Error("Could not list database metadata")).mockResolvedValueOnce({instanceName:"alpha",databases:[]});setup(load);fireEvent.click(screen.getByText("alpha"));await screen.findByRole("alert");expect(screen.queryByText("No databases found")).not.toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"Reload databases"}));await screen.findByText("No databases found");
  });
  it("clears pending reads on refresh and rejects mismatched responses",async()=>{
    let finish!:(value:GcpSqlDatabasesResult)=>void;const view=setup(vi.fn(()=>new Promise<GcpSqlDatabasesResult>((resolve)=>{finish=resolve;})));fireEvent.click(screen.getByText("alpha"));fireEvent.click(screen.getByRole("button",{name:"Refresh"}));await act(async()=>{finish(response("alpha"));});expect(view.onRefresh).toHaveBeenCalledOnce();expect(screen.queryByText("应用数据库")).not.toBeInTheDocument();
    view.unmount();setup(vi.fn(async()=>response("beta")));fireEvent.click(screen.getByText("alpha"));await screen.findByRole("alert");expect(screen.queryByText("应用数据库")).not.toBeInTheDocument();
  });
  it("does not apply a completed request to a remounted view",async()=>{
    let finish!:(value:GcpSqlDatabasesResult)=>void;const view=setup(vi.fn(()=>new Promise<GcpSqlDatabasesResult>((resolve)=>{finish=resolve;})));fireEvent.click(screen.getByText("alpha"));view.unmount();setup();await act(async()=>{finish(response("alpha"));});expect(screen.queryByText("应用数据库")).not.toBeInTheDocument();
  });
});
