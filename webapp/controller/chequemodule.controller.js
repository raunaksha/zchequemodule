sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageBox",
  "zchequemodule/model/formatter",
  "sap/ui/model/FilterOperator",
  "sap/ui/model/Filter",
  "sap/m/BusyDialog",
  "sap/ui/model/json/JSONModel",
  "sap/ui/export/Spreadsheet",
  "sap/ui/export/library"
], (Controller, MessageBox, formatter, FilterOperator, Filter, BusyDialog, JSONModel, Spreadsheet, exportLibrary) => {
  "use strict";
  var EdmType = exportLibrary.EdmType;
  return Controller.extend("zchequemodule.controller.chequemodule", {
    formatter: formatter,
    onInit() {
      sap.ui.getCore().getMessageManager().registerObject(this.getView(), true);


      var oRouter = sap.ui.core.UIComponent.getRouterFor(this);

      oRouter.getRoute("ChequeReport").attachPatternMatched(this._onLoadChequeReport, this);
      oRouter.getRoute("NewCheque").attachPatternMatched(this._onRouteMatched, this);

      oRouter.getRoute("PresentToBank").attachPatternMatched(this._onChequeListRouteMatched, this);
      var oFilterModel = new sap.ui.model.json.JSONModel({
        filters: {
          companyCode: "",
          companyName: "",
          customerNo: "",
          chequeNumber: "",
          ifscCode: ""
        },
        activeFilters: []
      });
      this.getView().setModel(oFilterModel, "applyFilter");
      this.oBusyDialog = new BusyDialog();

      // --- Present To Bank: sticky (search-independent) cheque selection ---
      // Selections must survive re-binding of the table, which happens on every
      // "Go" in the filter bar. We therefore keep our own basket of selected
      // cheques and re-apply it to the table after each rebind.
      this._mSelectedCheques = {};
      this.getView().setModel(new JSONModel({
        count: 0,
        max: this.MAX_CHEQUE_SELECTION
      }), "chequeSelection");

      // Present To Bank: cheque number is a MultiInput, allow manually typed
      // cheque numbers to become tokens as well (value help is the main path).
      const oChequeNumberFilter = this.byId("chequeNumberInput");
      if (oChequeNumberFilter && oChequeNumberFilter.addValidator) {
        oChequeNumberFilter.addValidator(function (oArgs) {
          const sText = (oArgs.text || "").trim();
          return sText ? new sap.m.Token({ key: sText, text: sText }) : null;
        });
      }

    },

    // Maximum number of cheques that can be presented in one transaction
    MAX_CHEQUE_SELECTION: 40,

    /**
     * Builds a stable business key for a cheque row so a selection can be
     * recognised again after the table has been re-bound with new filters.
     */
    _getChequeKey: function (oData, oContext) {
      if (!oData) {
        return null;
      }
      if (oData.Companycode || oData.Chequeno) {
        return [
          oData.Companycode || "",
          oData.Ifsccode || "",
          oData.Customerno || "",
          oData.Chequeno || ""
        ].join("|");
      }
      // Fallback: OData key predicate path
      return oContext && oContext.getPath ? oContext.getPath() : null;
    },

    _getSelectedCheques: function () {
      var mSelected = this._mSelectedCheques || {};
      return Object.keys(mSelected).map(function (sKey) {
        return mSelected[sKey];
      });
    },

    _updateChequeSelectionModel: function () {
      var oModel = this.getView().getModel("chequeSelection");
      if (oModel) {
        oModel.setProperty("/count", this._getSelectedCheques().length);
      }
    },

    /**
     * Table selectionChange handler. Adds/removes rows from the sticky basket.
     * Handles single row clicks as well as the "select all" checkbox.
     */
    onChequeSelectionChange: function (oEvent) {
      if (this._bReapplyingSelection) {
        return; // ignore events triggered by our own re-apply
      }
      var bSelected = oEvent.getParameter("selected");
      var aItems = oEvent.getParameter("listItems");
      if (!aItems || !aItems.length) {
        var oItem = oEvent.getParameter("listItem");
        aItems = oItem ? [oItem] : [];
      }

      aItems.forEach(function (oItem) {
        var oContext = oItem.getBindingContext();
        if (!oContext) {
          return;
        }
        var oData = oContext.getObject();
        var sKey = this._getChequeKey(oData, oContext);
        if (!sKey) {
          return;
        }
        if (bSelected) {
          this._mSelectedCheques[sKey] = Object.assign({}, oData);
        } else {
          delete this._mSelectedCheques[sKey];
        }
      }.bind(this));

      this._updateChequeSelectionModel();
    },

    /**
     * Runs after every table update (initial load, filter change, growing).
     * Re-ticks rows that are still part of the sticky basket.
     */
    onChequeTableUpdateFinished: function (oEvent) {
      var oTable = oEvent.getSource();
      var mSelected = this._mSelectedCheques || {};

      this._bReapplyingSelection = true;
      try {
        oTable.getItems().forEach(function (oItem) {
          var oContext = oItem.getBindingContext();
          if (!oContext) {
            return;
          }
          var sKey = this._getChequeKey(oContext.getObject(), oContext);
          var bShouldBeSelected = !!(sKey && mSelected[sKey]);
          if (oItem.getSelected() !== bShouldBeSelected) {
            oTable.setSelectedItem(oItem, bShouldBeSelected, false);
          }
        }.bind(this));
      } finally {
        this._bReapplyingSelection = false;
      }

      this._updateChequeSelectionModel();
    },

    /**
     * Clears the sticky basket and any ticks currently shown in the table.
     */
    onClearChequeSelection: function () {
      this._mSelectedCheques = {};
      var oTable = this.byId("chequeTable");
      if (oTable) {
        this._bReapplyingSelection = true;
        try {
          oTable.removeSelections(true);
        } finally {
          this._bReapplyingSelection = false;
        }
      }
      this._updateChequeSelectionModel();
    },
    _onRouteMatched: function () {
      this.clearFormData();
    },
    clearFormData: function () {

      var oView = this.getView();
      this.onClearFilters();

      // Define which types of controls you want to reset
      var aControlTypes = [
        "sap.m.Input",
        "sap.m.DatePicker",
        "sap.m.Select",
        "sap.m.MultiInput",
        "sap.m.TextArea",
        "sap.m.ComboBox"
      ];

      // Recursively reset values of all matching controls
      aControlTypes.forEach(function (sType) {
        oView.findAggregatedObjects(true, function (oControl) {
          if (oControl.getMetadata().getName() === sType) {
            // Clear based on control type
            if (oControl.setValue) {
              oControl.setValue("");
            }
            if (sType === "sap.m.Select" && oControl.setSelectedKey) {
              oControl.setSelectedKey("");
            }
            if (sType === "sap.m.DatePicker" && oControl.setDateValue) {
              oControl.setDateValue(null);
            }
          }
        });
      });

      var oFilterBar = this.byId("filterbar");
      if (oFilterBar && oFilterBar.clear) {
        oFilterBar.clear();
      }



    },
    _onChequeListRouteMatched: function () {
      // Entering the screen always starts with an empty selection
      this.onClearChequeSelection();
      var oTable = this.byId("chequeTable");
      if (oTable) {
        var oBinding = oTable.getBinding("items");
        if (oBinding) {
          oBinding.refresh();
        }
      }
      var oFilterModel = this.getView().getModel("filters");
      if (oFilterModel) {
        oFilterModel.setData({
          companyCode: "",
          companyName: "",
          customerNo: "",
          chequeNumber: "",
          ifscCode: ""
        });
      }

      // Reset the FilterBar if used
      var oFilterBar = this.byId("filterbar");
      if (oFilterBar && oFilterBar.clear) {
        oFilterBar.clear();
      }
    },
    // _onLoadChequeReport: function () {
    //   var oModel = this.getOwnerComponent().getModel(); // OData V4 model
    //   var that = this;
    //   var oJSONModel = new sap.ui.model.json.JSONModel();

    //   // Load data using JSONModel's loadData (bypasses OData completely)
    //   var relativePath = "/sap/opu/odata4/sap/zsb_cheque_details_sfa_v4/srvd/sap/zsd_cheque_details_sfa/0001"
    //   oJSONModel.loadData(`${relativePath}/ZMM_CHEQUE_MODULE_REPORT`);

    //   oJSONModel.attachRequestCompleted(function () {
    //     that.getView().setModel(oJSONModel, "ChequeReportData");
    //   });

    // },

    _populateBankName: async function (sSelectedIfsc) {
      // var that = this;
      var oView = this.getView();
      var oBankInput = this.byId("bankName")
      oBankInput.setValue(""); // Reset

      const oModel = this.getView().getModel();


      const oContext = oModel.bindList("/ZMM_IFSC_CODE_VALUE_HELP", undefined, undefined,
        new sap.ui.model.Filter({
          path: "BankInternalID",
          operator: sap.ui.model.FilterOperator.EQ,
          value1: sSelectedIfsc
        })
      )
      const iLength = oContext.getLength();
      // let aPartners = [];
      try {
        const oData = await oContext.requestContexts(0, iLength);
        if (oData.length > 0) {
          const oSelectedData = oData[0].getObject();
          const bankName = oSelectedData.BankName;
          oView.byId("bankName").setValue(bankName);

        } else {
          oView.byId("bankName").setValue(""); // Reset field
          console.log("No record found for IFSC:", sSelectedIfsc);
        }

      } catch (err) {
        console.error("Error fetching value help data:", err);
        oView.byId("bankName").setValue(""); // Reset on error
      }

    },
    onPrintCheque: async function () {
      debugger;
      const oModel = this.getView().getModel();
      const oTable = this.byId("chequeTable");
      // Use the sticky basket, not just the rows visible after the last search
      const aChequeData = this._getSelectedCheques();
      const sBankAccountNo = this.byId("bankAccountInput").getValue();


      if (aChequeData.length === 0 || !sBankAccountNo) {
        MessageBox.warning("Select a cheque records and  Bank Account Number.");
        return;
      }
      if (aChequeData.length > this.MAX_CHEQUE_SELECTION) {
        MessageBox.warning("You cannot select more than " + this.MAX_CHEQUE_SELECTION + " records");
        return;
      }
      const aChequePayload = aChequeData.map(oData => {
        return {
          customerno: oData.Customerno,
          ifsccode: oData.Ifsccode,
          chequeno: oData.Chequeno
        };
      });
      const sCompanyCode = aChequeData[0].Companycode;
      const bAllSameCompany = aChequeData.every(item => item.Companycode === sCompanyCode);
      if (!bAllSameCompany) {
        MessageBox.warning("All selected cheques must belong to the same Company Code.");
        return;
      }
      const oTableBinding = oTable.getBinding("items");
      if (!oTableBinding) {
        MessageBox.warning("Please search for cheques before printing.");
        return;
      }
      const oCollectionContext = oTableBinding.getHeaderContext();

      // ✅ Call the collection-bound action
      this.oBusyDialog.open();
      const oActionBinding = oModel.bindContext(
        "com.sap.gateway.srvd.zsd_cheque_details_sfa.v0001.print(...)",
        oCollectionContext,
        {
          $$updateGroupId: "$auto"
        }
      );
      oActionBinding.setParameter("companycode", sCompanyCode);
      oActionBinding.setParameter("Accountno", sBankAccountNo);
      oActionBinding.setParameter("_cheque", aChequePayload);

      try {
        await oActionBinding.execute();
        const oResult = await oActionBinding.requestObject();
        if (!oResult) {
          MessageBox.warning("No response received from print service.");
          return;
        }
        let base64PDF1 = oResult?.value || oResult?.PdfContent || oResult?.attachment;
        let base64PDFConverted = base64PDF1.replace(/-/g, "+").replace(/_/g, "/").replace(/'/g, "");

        // this.base64ToBinary(base64PDF);
        this.oBusyDialog.close();
        MessageBox.success("Cheque Printed Successfully. The PDF and Excel report will be downloaded.",
          {
            onClose: function () {
              this.base64ToBinary(base64PDFConverted);
              // Excel report is built from the captured rows, so it must run
              // before the selection basket is cleared below.
              this.exportPresentToBankExcel(aChequeData, sBankAccountNo);
              var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
              oRouter.navTo("Routechequemodule", {}, true);
              this.onClearChequeSelection();
              this.clearFormData();

            }.bind(this)
          }
        )

      } catch (err) {
        this.oBusyDialog.close();
        console.error("Print failed", err);
        MessageBox.error("Failed to print cheque.");
      }
    },

    base64ToBinary: function (base64) {
      const sDecodedFile = window.atob(base64);
      // var sFileName = "Cheque_Details.pdf"
      const byteArray = new Uint8Array(sDecodedFile.length);

      // Convert binary string to byte array
      for (let i = 0; i < sDecodedFile.length; i++) {
        byteArray[i] = sDecodedFile.charCodeAt(i);
      }

      // Create a Blob from the byte array
      const blob = new Blob([byteArray], { type: "application/pdf" });

      // Create a URL for the Blob and open it in a new tab
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl);
    },

    /**
     * Generates the Present-To-Bank report as an .xlsx file for the cheques
     * that were just presented. Runs alongside the PDF so the user gets both
     * outputs from a single Print action.
     *
     * @param {object[]} aChequeData  the presented cheque records
     * @param {string} sBankAccountNo the bank format / account number used
     * @returns {Promise} resolves once the workbook has been built
     */
    exportPresentToBankExcel: function (aChequeData, sBankAccountNo) {
      if (!aChequeData || !aChequeData.length) {
        return Promise.resolve();
      }

      // Flatten to plain rows so the workbook does not depend on the table
      // binding, which is cleared right after a successful print.
      const aRows = aChequeData.map(oData => {
        return {
          Companycode: oData.Companycode || "",
          CustomerCode: formatter.customerCode(oData),
          Customerno: oData.Customerno || "",
          Ifsccode: oData.Ifsccode || "",
          BankName: oData.BankName || "",
          Chequeno: oData.Chequeno || "",
          Issuedate: oData.Issuedate || null,
          ReasonCode: oData.ReasonCode || "",
          Amount: oData.Amount === null || oData.Amount === undefined || oData.Amount === ""
            ? null
            : parseFloat(oData.Amount),
          BankAccountNo: sBankAccountNo || ""
        };
      });

      const aCols = [
        { label: "Company Code", property: "Companycode", type: EdmType.String },
        { label: "Customer Code", property: "CustomerCode", type: EdmType.String },
        { label: "Customer Number", property: "Customerno", type: EdmType.String },
        { label: "IFSC Code", property: "Ifsccode", type: EdmType.String },
        { label: "Bank Name", property: "BankName", type: EdmType.String },
        { label: "Cheque No", property: "Chequeno", type: EdmType.String },
        { label: "Cheque Received Date", property: "Issuedate", type: EdmType.Date },
        { label: "Reason Code", property: "ReasonCode", type: EdmType.String },
        { label: "Amount", property: "Amount", type: EdmType.Number, scale: 2 },
        { label: "Bank Format / Account No", property: "BankAccountNo", type: EdmType.String }
      ];

      const sTimestamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "_");
      const sFileName = "PresentToBank_" + (aRows[0].Companycode || "Report") + "_" + sTimestamp + ".xlsx";

      const oSheet = new Spreadsheet({
        workbook: { columns: aCols },
        dataSource: aRows,
        fileName: sFileName,
        worker: false
      });

      return oSheet.build()
        .catch(function (oError) {
          console.error("Excel export failed", oError);
          sap.m.MessageToast.show("Cheques were presented, but the Excel report could not be generated.");
        })
        .finally(function () {
          oSheet.destroy();
        });
    },

    onProcess: function () {
      // Get the selected button key from custom data
      var selectedBtn = this.byId("rbgChequeOptions").getSelectedButton();
      var navKey = selectedBtn.getCustomData()[0].getValue();

      // Navigate to the route
      this._getRouter().navTo(navKey, {}, true);
    },
    _getRouter: function () {
      return sap.ui.core.UIComponent.getRouterFor(this);
    },
    onNavBack: function () {
      var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
      oRouter.navTo("Routechequemodule", {}, true); // true = replace history
      this.clearFormData();
    },
    formatDateToOData: function (oDate) {
      if (!oDate) return null;
      var year = oDate.getFullYear();
      var month = (oDate.getMonth() + 1).toString().padStart(2, '0');
      var day = oDate.getDate().toString().padStart(2, '0');

      return year + "-" + month + "-" + day;
    },
    // onPressChequeCreation: function () {
    //   debugger;
    //   var oView = this.getView();

    //   var companyCode = this.byId("companyCode").getSelectedKey();
    //   var CustomerNo = this.byId("customer").getValue();
    //   var IFSCCode = this.byId("ifscCode").getValue();
    //   var ChequeNo = this.byId("chequeNo").getValue();
    //   var IssueDate = this.byId("issueDate").getDateValue();
    //   var ValueDate = this.byId("valueDate").getDateValue();
    //   var Amount = parseFloat(this.byId("amount").getValue()).toFixed(2);
    //   var salesmanId = this.byId("salesmanId").getValue();
    //   var ReasonCode = this.byId("IdreasonCode").getSelectedKey();
    //   var bankName = this.byId("bankName").getValue();

    //   var formattedIssueDate = this.formatDateToOData(IssueDate);
    //   var formattedValueDate = this.formatDateToOData(ValueDate);
    //   if (!companyCode || !CustomerNo || !IFSCCode || !ChequeNo || !IssueDate || !ValueDate || !Amount || !salesmanId) {
    //     MessageBox.warning("Please fill all mandatory fields.");
    //     return;
    //   }

    //   // Construct payload
    //   var oPayload = {
    //     "Companycode": companyCode,
    //     "Salesmanid": salesmanId,
    //     "Customerno": CustomerNo,
    //     "Ifsccode": IFSCCode,
    //     "Chequeno": ChequeNo,
    //     "Issuedate": formattedIssueDate,
    //     "Valuedate": formattedValueDate,
    //     "Amount": Amount,
    //     "Remark": "",
    //     "ReasonCode": ReasonCode,
    //     "CodeDesc": "",
    //     "BounceIndicator": "",
    //     "BankName": bankName,


    //   };
    //   // this.oBusyDialog.open();
    //   var oModel = oView.getModel();
    //   var oListBinding = oModel.bindList("/ZC_CHEQUE_DETAILS_SFA");
    //   var oContext = oListBinding.create(oPayload);
    //   this.getView().setBindingContext(oContext);

    //   oContext.created().then(() => {
    //     oContext.requestObject().then((oData) => {
    //       if (oData) {
    //         MessageBox.success("Cheque created successfully", {
    //           onClose: function () {
    //             var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
    //             oRouter.navTo("Routechequemodule", {}, true);
    //             this.clearFormData();
    //           }.bind(this)
    //         });
    //       } else {
    //         // Something went wrong, even though `created()` resolved
    //         MessageBox.error("Failed to create cheque. Please check the data or try again.");
    //       }
    //     });
    //     // this.oBusyDialog.close();
    //     // MessageBox.success("Cheque created successfully", {
    //     //   onClose: function () {

    //     //     var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
    //     //     oRouter.navTo("Routechequemodule", {}, true);
    //     //     this.clearFormData();
    //     //   }.bind(this)
    //     // });
    //   }).catch((oError) => {
    //     // this.oBusyDialog.close();
    //     let sErrorMessage = "An unexpected error occurred while creating the cheque.";

    //     MessageBox.error(sErrorMessage);
    //   });

    // },

    // onPressChequeCreation: function () {
    //   debugger;
    //   var oView = this.getView();

    //   var companyCode = this.byId("companyCode").getSelectedKey();
    //   var CustomerNo = this.byId("customer").getValue();
    //   var IFSCCode = this.byId("ifscCode").getValue();
    //   var ChequeNo = this.byId("chequeNo").getValue();
    //   var IssueDate = this.byId("issueDate").getDateValue();
    //   var ValueDate = this.byId("valueDate").getDateValue();
    //   var Amount = parseFloat(this.byId("amount").getValue()).toFixed(2);
    //   var salesmanId = this.byId("salesmanId").getValue();
    //   var ReasonCode = this.byId("IdreasonCode").getSelectedKey();
    //   var bankName = this.byId("bankName").getValue();

    //   var formattedIssueDate = this.formatDateToOData(IssueDate);
    //   var formattedValueDate = this.formatDateToOData(ValueDate);
    //   if (!companyCode || !CustomerNo || !IFSCCode || !ChequeNo || !IssueDate || !ValueDate || !Amount || !salesmanId) {
    //     MessageBox.warning("Please fill all mandatory fields.");
    //     return;
    //   }

    //   // Construct payload
    //   var oPayload = {
    //     "Companycode": companyCode,
    //     "Salesmanid": salesmanId,
    //     "Customerno": CustomerNo,
    //     "Ifsccode": IFSCCode,
    //     "Chequeno": ChequeNo,
    //     "Issuedate": formattedIssueDate,
    //     "Valuedate": formattedValueDate,
    //     "Amount": Amount,
    //     "Remark": "",
    //     "ReasonCode": ReasonCode,
    //     "CodeDesc": "",
    //     "BounceIndicator": "",
    //     "BankName": bankName,


    //   };
    //   // this.oBusyDialog.open();
    //   var oModel = oView.getModel();
    //   var oListBinding = oModel.bindList("/ZC_CHEQUE_DETAILS_SFA");
    //   // this.handleODataErrors();
    //   var oContext = oListBinding.create(oPayload);
    //   // this.getView().setBindingContext(oContext);

    //   oContext.created().then(() => {
    //     const aMessages = sap.ui.getCore().getMessageManager().getMessageModel().getData();
    //     const oError = aMessages.find(msg => msg.type === "Error");

    //     if (oError) {
    //       this.showErrorMessages(); // Show errors if any
    //     } else {
    //       MessageBox.success("Cheque created successfully", {
    //         onClose: function () {
    //           var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
    //           oRouter.navTo("Routechequemodule", {}, true);
    //           this.clearFormData();
    //         }.bind(this)
    //       });
    //     }

    //   }).catch((oError) => {
    //     // this.oBusyDialog.close();
    //     // MessageBox.error("An unexpected error occurred while creating the cheque.");
    //     this.showErrorMessages();

    //   });

    // },
    onPressChequeCreation: function () {
      debugger;
      const oView = this.getView();
      const oModel = oView.getModel();
      // const oMessageManager = sap.ui.getCore().getMessageManager();

      const companyCode = this.byId("companyCode").getSelectedKey();
      const CustomerNo = this.byId("customer").getValue();
      const IFSCCode = this.byId("ifscCode").getValue();
      const ChequeNo = this.byId("chequeNo").getValue();
      const IssueDate = this.byId("issueDate").getDateValue();
      const ValueDate = this.byId("valueDate").getDateValue();
      const Amount = parseFloat(this.byId("amount").getValue()).toFixed(2);
      const salesmanId = this.byId("salesmanId").getValue();
      const ReasonCode = this.byId("IdreasonCode").getSelectedKey();
      const bankName = this.byId("bankName").getValue();

      const formattedIssueDate = this.formatDateToOData(IssueDate);
      const formattedValueDate = this.formatDateToOData(ValueDate);

      if (!companyCode || !CustomerNo || !IFSCCode || !ChequeNo || !IssueDate || !ValueDate || !Amount || !salesmanId) {
        MessageBox.warning("Please fill all mandatory fields.");
        return;
      }

      const oPayload = {
        "Companycode": companyCode,
        "Salesmanid": salesmanId,
        "Customerno": CustomerNo,
        "Ifsccode": IFSCCode,
        "Chequeno": ChequeNo,
        "Issuedate": formattedIssueDate,
        "Valuedate": formattedValueDate,
        "Amount": Amount,
        "Remark": "",
        "ReasonCode": ReasonCode,
        "CodeDesc": "",
        "BounceIndicator": "",
        "BankName": bankName
      };

      // Create context - trigger the batch
      // const oListBinding = oModel.bindList("/ZC_CHEQUE_DETAILS_SFA");
      const oContext = oModel.bindList("/ZC_CHEQUE_DETAILS_SFA", undefined, undefined, undefined, {
        $$groupId: "$auto"
      }).create(oPayload);
      // this.oContext = oContext; 
      // var oMessageManager = sap.ui.getCore().getMessageManager();

      // // 🧹 Step 1: Keep only first two messages before new submit
      // var aMessages = oMessageManager.getMessageModel().getData();
      // var aKeep = aMessages.slice(0, 2);
      // oMessageManager.removeAllMessages();
      // aKeep.forEach(function (oMsg) {
      //   oMessageManager.addMessages(oMsg);
      // });
      oModel.submitBatch("$auto")
        .then(function (oData, oResponse) {
          sap.ui.getCore().getMessageManager().getMessageModel().refresh();
          let errMsg = "The key value is already in use. Please enter a different one.";
          const oController = this;

          const aMessages = sap.ui.getCore().getMessageManager().getMessageModel().getData();
          const aErrors = aMessages.filter(msg => msg.type === "Error");

          if (aErrors.length) {
            const bMatch = aErrors.some(msg => msg.message === errMsg);

            if (bMatch) {
              MessageBox.error(errMsg);
            } else {
              MessageBox.success("Cheque created successfully", {
                onClose: function () {
                  var oRouter = sap.ui.core.UIComponent.getRouterFor(oController);
                  oRouter.navTo("Routechequemodule", {}, true);
                  oController.clearFormData();
                }
              });
            }
          }
        }.bind(this))
        .catch(function (oError) {
          sap.m.MessageBox.error("Error while fetching data: " + oError.message);
        });
    },


    handleODataErrors: function () {
      const oMessageManager = sap.ui.getCore().getMessageManager();
      const aMessages = oMessageManager.getMessageModel().getData();

      // Filter only error messages
      const aErrorMessages = aMessages.filter(msg => msg.type === "Error");

      if (aErrorMessages.length > 0) {
        const sCombinedMessage = aErrorMessages.map(msg => msg.message).join("\n");

        MessageBox.error(sCombinedMessage);

        // Clear the messages after displaying (optional)
        oMessageManager.removeAllMessages();
      }
    },

    onIfSCHelpRequest: function (oEvent) {
      this._oCurrentInput = oEvent.getSource();

      // Check if the dialog is already created
      if (!this._oValueHelpIFSCDialog) {
        // Create the dialog from the XML fragment if it doesn't exist
        this._oValueHelpIFSCDialog = sap.ui.xmlfragment(
          "zchequemodule.fragment.IfscCodeDialog",
          this
        );
        this.getView().addDependent(this._oValueHelpIFSCDialog);
      }

      // Open the dialog
      this._oValueHelpIFSCDialog.open();
    },

    onPressBounceChequeUpdate: async function () {
      debugger;
      var oView = this.getView();
      var oModel = oView.getModel();
      var companyCode = this.byId("IDcompanyCode").getSelectedKey();
      var CustomerNo = this.byId("IDcustomer").getValue();
      var IFSCCode = this.byId("IDifscCode").getValue();
      var ChequeNo = this.byId("IDchequeNo").getValue();
      var IDPenaltyAmount = parseFloat(this.byId("IDPenaltyAmount").getValue()).toFixed(2);
      var BounceDate = this.byId("IDBounceDate").getDateValue();
      var ReasonCodeValue = this.byId("IDreasonCode").getSelectedKey();
      var HouseBank = this.byId("IDHouseBank").getValue();
      var Reason = this.byId("IDReason").getValue();

      var formattedBounceDate = this.formatDateToOData(BounceDate);

      // Validate mandatory fields
      if (!companyCode || !CustomerNo || !IFSCCode || !ChequeNo || !ReasonCodeValue || !IDPenaltyAmount) {
        MessageBox.warning("Please fill all mandatory fields.");
        return;
      }



      const oBusyDialog = new sap.m.BusyDialog();
      oBusyDialog.open();

      try {
        // Get collection context (required for collection-bound actions)
        const oBinding = oModel.bindList("/ZC_CHEQUE_DETAILS_SFA");
        const oCollectionContext = oBinding.getHeaderContext();

        // Bind and call the action
        const oActionBinding = oModel.bindContext(
          "com.sap.gateway.srvd.zsd_cheque_details_sfa.v0001.post(...)",
          oCollectionContext,
          {
            $$updateGroupId: "$auto",

          }
        );
        oActionBinding.setParameter("companycode", companyCode);
        oActionBinding.setParameter("customerno", CustomerNo);
        oActionBinding.setParameter("ifsccode", IFSCCode);
        oActionBinding.setParameter("chequeno", ChequeNo);
        oActionBinding.setParameter("bouncedate", formattedBounceDate);
        oActionBinding.setParameter("reasoncode", ReasonCodeValue);
        oActionBinding.setParameter("penaltyamt", IDPenaltyAmount);
        oActionBinding.setParameter("house_bank", HouseBank);
        oActionBinding.setParameter("bounce_ind", "X");
        oActionBinding.setParameter("reason", Reason);

        //const oResultContext = await oActionBinding.execute();
        // const oResult = oResultContext?.getObject();
        oActionBinding.execute().then(function () {
          oBusyDialog.close();
          if (oActionBinding.getBoundContext().getProperty("message_type") === "S") {
            var msg = oActionBinding.getBoundContext().getProperty("message");
          } else {
            msg = '';
          }
          MessageBox.success("Cheque updated successfully " + msg, {
            onClose: function () {
              const oRouter = sap.ui.core.UIComponent.getRouterFor(this);
              oRouter.navTo("Routechequemodule", {}, true);
            }.bind(this)
          });

          oModel.refresh();
        }.bind(this));



      } catch (oError) {
        oBusyDialog.close();
        MessageBox.error("Failed to update cheque: " + (oError.message || "Unknown error"));
        console.error("Cheque update error:", oError);
      }
    },





    onPressChequeDataChange: function () {

      var oModel = this.getView().getModel();

      // Get input values
      var companyCode = this.byId("IDDcompanyCode").getSelectedKey();
      var CustomerNo = this.byId("IDDcustomer").getValue();;
      var ChequeNo = this.byId("IDDchequeNo").getValue();
      var IFSCCode = this.byId("IDDifscCode").getValue();
      var ValueDate = this.byId("IDDvalueDate").getDateValue();
      var ReasonCodeValue = this.byId("IDDreasonCode").getSelectedKey();
      var formattedValueDate = this.formatDateToOData(ValueDate);
      if (!companyCode || !CustomerNo || !IFSCCode || !ChequeNo || !ReasonCodeValue) {
        MessageBox.warning("Please fill all mandatory fields.");
        return;
      }
      var sPath = "/ZC_CHEQUE_DETAILS_SFA(" +
        "Companycode='" + companyCode + "'," +
        "Customerno='" + CustomerNo + "'," +
        "Ifsccode='" + IFSCCode + "'," +
        "Chequeno='" + ChequeNo + "'" +
        ")";

      var oBusyDialog = new sap.m.BusyDialog();
      oBusyDialog.open();
      var oContextBinding = oModel.bindContext(sPath);
      // Wait for context to be ready
      oContextBinding.requestObject().then((oData) => {
        if (oData) {
          var oContext = oContextBinding.getBoundContext();

          // Set the new values
          oContext.setProperty("ReasonCode", ReasonCodeValue);
          oContext.setProperty("BounceIndicator", "X");
          oContext.setProperty("Valuedate", formattedValueDate);

          // Submit changes (V4 does batching by default)
          var sGroupId = oContextBinding.getUpdateGroupId() || oModel.getUpdateGroupId() || "$auto";

          oModel.submitBatch(sGroupId).then(() => {
            oBusyDialog.close()
            MessageBox.success("Cheque data changed successfully", {
              onClose: function () {
                var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
                oRouter.navTo("Routechequemodule", {}, true);
              }.bind(this)
            });
            oModel.refresh();
          }).catch((oError) => {
            oBusyDialog.close()
            MessageBox.error("Cheque record not found.");
          });
        } else {
          oBusyDialog.close()
          MessageBox.error("Cheque record not found");
        }
      }).catch((oError) => {
        oBusyDialog.close()
        MessageBox.error("Cheque record not found");
      });



    },
    onPressChequeDataDelete: function () {
      var oModel = this.getView().getModel();
      var companyCode = this.byId("IDDcompanyCode").getSelectedKey();
      var CustomerNo = this.byId("IDDcustomer").getValue();
      var ChequeNo = this.byId("IDDchequeNo").getValue();
      var IFSCCode = this.byId("IDDifscCode").getValue();

      if (!companyCode && !CustomerNo && !ChequeNo && !IFSCCode) {
        MessageBox.error("Please enter mandotory fileds");
        return;
      }

      // Build the path to the specific cheque record
      var sPath = "/ZC_CHEQUE_DETAILS_SFA(" +
        "Companycode='" + companyCode + "'," +
        "Customerno='" + CustomerNo + "'," +
        "Ifsccode='" + IFSCCode + "'," +
        "Chequeno='" + ChequeNo + "'" +
        ")";

      // Confirm deletion
      MessageBox.confirm("Are you sure you want to delete this cheque?", {
        actions: [MessageBox.Action.YES, MessageBox.Action.NO],
        onClose: function (oAction) {
          var oBusyDialog = new sap.m.BusyDialog();
          oBusyDialog.open();
          if (oAction === MessageBox.Action.YES) {
            var oContextBinding = oModel.bindContext(sPath);

            // Wait for context to be ready
            oContextBinding.requestObject().then((oData) => {
              if (oData) {
                var oContext = oContextBinding.getBoundContext();

                //Get groupId for batching
                var sGroupId = oContextBinding.getUpdateGroupId() || oModel.getUpdateGroupId() || "$auto";

                // 🔥 Call delete on the context
                oContext.delete(sGroupId).then(() => {
                  oBusyDialog.close()
                  MessageBox.success("Cheque record deleted successfully", {
                    onClose: function () {
                      var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
                      oRouter.navTo("Routechequemodule", {}, true);
                    }.bind(this)
                  });
                }).catch((oError) => {
                  oBusyDialog.close()
                  MessageBox.error("Failed to delete cheque record.");
                });
              } else {
                oBusyDialog.close()
                MessageBox.error("Failed to delete cheque record.");
              }
            }).catch((oError) => {
              oBusyDialog.close()
              MessageBox.error("Failed to delete cheque record.");
            });
          }
        }.bind(this)
      });
    },
    /**
     * Builds the Amount filter from the Amount From / Amount To inputs.
     *
     * @returns {sap.ui.model.Filter|null|false} the filter, null when no amount
     *   was entered, or false when the entered values are invalid.
     */
    _buildAmountFilter: function () {
      const oFromControl = this.byId("amountFromInput");
      const oToControl = this.byId("amountToInput");
      if (!oFromControl || !oToControl) {
        return null;
      }

      const sFrom = (oFromControl.getValue() || "").trim();
      const sTo = (oToControl.getValue() || "").trim();

      oFromControl.setValueState("None");
      oToControl.setValueState("None");

      if (!sFrom && !sTo) {
        return null;
      }

      const fFrom = sFrom === "" ? null : Number(sFrom);
      const fTo = sTo === "" ? null : Number(sTo);

      if (sFrom !== "" && !isFinite(fFrom)) {
        oFromControl.setValueState("Error");
        oFromControl.setValueStateText("Enter a valid number");
        MessageBox.warning("Please enter a valid numeric value for Amount From.");
        return false;
      }
      if (sTo !== "" && !isFinite(fTo)) {
        oToControl.setValueState("Error");
        oToControl.setValueStateText("Enter a valid number");
        MessageBox.warning("Please enter a valid numeric value for Amount To.");
        return false;
      }
      if (fFrom !== null && fTo !== null && fFrom > fTo) {
        oFromControl.setValueState("Error");
        oToControl.setValueState("Error");
        oToControl.setValueStateText("Amount To must be greater than or equal to Amount From");
        MessageBox.warning("Amount To must be greater than or equal to Amount From.");
        return false;
      }

      // Edm.Decimal is compared as a string literal in OData V4
      if (fFrom !== null && fTo !== null) {
        return new sap.ui.model.Filter("Amount", sap.ui.model.FilterOperator.BT, String(fFrom), String(fTo));
      }
      if (fFrom !== null) {
        return new sap.ui.model.Filter("Amount", sap.ui.model.FilterOperator.GE, String(fFrom));
      }
      return new sap.ui.model.Filter("Amount", sap.ui.model.FilterOperator.LE, String(fTo));
    },

    /**
     * Clears the error state while the user is correcting an amount value.
     */
    onAmountFilterChange: function (oEvent) {
      const oControl = oEvent.getSource();
      if (oControl.getValueState() !== "None") {
        oControl.setValueState("None");
        oControl.setValueStateText("");
      }
    },

    /**
     * Returns the cheque numbers entered in a filter control.
     * Works for both sap.m.MultiInput (tokens) and a plain sap.m.Input (value),
     * so the same helper can be reused by the single-select screens.
     */
    _getChequeNumbers: function (sControlId) {
      const oControl = this.byId(sControlId);
      if (!oControl) {
        return [];
      }
      if (oControl.getTokens) {
        return oControl.getTokens()
          .map(function (oToken) { return oToken.getKey() || oToken.getText(); })
          .filter(Boolean);
      }
      const sValue = oControl.getValue();
      return sValue ? [sValue] : [];
    },

    /**
     * Keeps the MultiInput value state clean when the user removes tokens.
     */
    onChequeTokenUpdate: function (oEvent) {
      const oControl = oEvent.getSource();
      oControl.setValueState("None");
      oControl.setValueStateText("");
    },

    onFilterPress: function (oEvent) {
      debugger;
      const oFilterBar = this.byId("filterbar");
      const aFilters = [];

      // Company Code - assuming MultiComboBox
      const oCompanyCodeControl = this.byId("companyCodeInput");
      const sCompanyCode = oCompanyCodeControl.getSelectedKey();
      if (sCompanyCode) {
        aFilters.push(new sap.ui.model.Filter("Companycode", sap.ui.model.FilterOperator.EQ, sCompanyCode));
      }

      // Customer Number - assuming it's an Input field
      const oCustomerControl = this.byId("customerNoInput");
      if (oCustomerControl) {
        const sCustomerno = oCustomerControl.getValue();
        if (sCustomerno) {
          aFilters.push(new sap.ui.model.Filter("Customerno", sap.ui.model.FilterOperator.EQ, sCustomerno));
        }
      }

      // IFSC Code - assuming it's an Input field
      const oIfscControl = this.byId("ifscCodeInputId");
      if (oIfscControl) {
        const sIfscCode = oIfscControl.getValue();
        if (sIfscCode) {
          aFilters.push(new sap.ui.model.Filter("Ifsccode", sap.ui.model.FilterOperator.EQ, sIfscCode));
        }
      }
      // Cheque Number - MultiInput, one or many values (OR combined)
      const aChequeNumbers = this._getChequeNumbers("chequeNumberInput");
      if (aChequeNumbers.length === 1) {
        aFilters.push(new sap.ui.model.Filter("Chequeno", sap.ui.model.FilterOperator.EQ, aChequeNumbers[0]));
      } else if (aChequeNumbers.length > 1) {
        aFilters.push(new sap.ui.model.Filter({
          filters: aChequeNumbers.map(function (sChequeNo) {
            return new sap.ui.model.Filter("Chequeno", sap.ui.model.FilterOperator.EQ, sChequeNo);
          }),
          and: false
        }));
      }

      const IssueDate = this.byId("IdIssueDateBack");
      const oFromDate = IssueDate.getDateValue();
      const oToDate = IssueDate.getSecondDateValue();

      if (oFromDate && oToDate) {
        const sFromDate = this.formatDate(oFromDate);
        const sToDate = this.formatDate(oToDate);

        aFilters.push(new sap.ui.model.Filter("Issuedate", sap.ui.model.FilterOperator.BT, sFromDate, sToDate));
      }

      // Amount range: both -> BT, only From -> GE, only To -> LE
      const oAmountFilter = this._buildAmountFilter();
      if (oAmountFilter === false) {
        return ''; // invalid input, message already shown
      }
      if (oAmountFilter) {
        aFilters.push(oAmountFilter);
      }

      if (aFilters.length === 0) {
        MessageBox.warning("Please Select Company Code.")
        return '';
      }
      var oTemplate = new sap.m.ColumnListItem({
        cells: [
          new sap.m.Text({ text: "{Companycode}" }),
          new sap.m.Text({ text: "{Ifsccode}" }),
          new sap.m.Text({ text: "{Customerno}" }),
          new sap.m.Text({ text: "{BankName}" }),
          new sap.m.Text({ text: "{Chequeno}" }),
          new sap.m.Text({ text: "{Issuedate}" }),
          new sap.m.Text({ text: "{ReasonCode}" }),
          new sap.m.Text({ text: "{Amount}" })
        ]
      });
      // Apply filters to the table
      const oTable = this.byId("chequeTable");
      const oBinding = oTable.getBinding("items");

      // oBinding.filter(aFilters);
      oTable.bindItems({
        path: "/ZC_CHEQUE_DETAILS_SFA",
        filters: aFilters,
        template: oTemplate
      });


    },

    onClearFilters: function () {
      // Clear all filter controls
      this.byId("companyCodeInput")?.setSelectedKey("");
      this.byId("customerNoInput")?.setValue("");
      this.byId("ifscCodeInputId")?.setValue("");
      const oChequeNumberFilter = this.byId("chequeNumberInput");
      if (oChequeNumberFilter) {
        if (oChequeNumberFilter.removeAllTokens) {
          oChequeNumberFilter.removeAllTokens();
        }
        oChequeNumberFilter.setValue("");
      }
      this.byId("IdIssueDateBack")?.setValue("");

      ["amountFromInput", "amountToInput"].forEach(function (sId) {
        var oInput = this.byId(sId);
        if (oInput) {
          oInput.setValue("");
          oInput.setValueState("None");
          oInput.setValueStateText("");
        }
      }.bind(this));

      // Resetting the filters also discards the retained cheque selection
      this.onClearChequeSelection();

      // Clear filters on the table
      const oTable = this.byId("chequeTable");
      // const oBinding = oTable?.getBinding("items");
      // if (oBinding) {
      //   oBinding.filter([]);
      // }
      if (oTable) {
        oTable.unbindItems();
      }
      // Optionally reset filter data model (if bound)
      const oFilterBar = this.byId("filterbar");
      if (oFilterBar?.setFilterData) {
        oFilterBar.setFilterData({});
      }
    },
    onFilterPressReport: function (oEvent) {
      debugger;
      const oFilterBar = this.byId("filterbar2");
      const aFilters = [];

      // Company Code - assuming MultiComboBox
      const oCompanyCodeControl = this.byId("companyCodeInput2");
      const sCompanyCode = oCompanyCodeControl.getSelectedKey();
      if (sCompanyCode) {
        aFilters.push(new sap.ui.model.Filter("Companycode", sap.ui.model.FilterOperator.EQ, sCompanyCode));
      }

      // Customer Number - assuming it's an Input field
      const oCustomerControl = this.byId("customerNoInput2");
      if (oCustomerControl) {
        const sCustomerno = oCustomerControl.getValue();
        if (sCustomerno) {
          aFilters.push(new sap.ui.model.Filter("customerno", sap.ui.model.FilterOperator.EQ, sCustomerno));
        }
      }

      // IFSC Code - assuming it's an Input field
      const oIfscControl = this.byId("ifscCodeInputId2");
      if (oIfscControl) {
        const sIfscCode = oIfscControl.getValue();
        if (sIfscCode) {
          aFilters.push(new sap.ui.model.Filter("ifsccode", sap.ui.model.FilterOperator.EQ, sIfscCode));
        }
      }
      const oChequeNumber = this.byId("chequeNumberInput2");
      if (oChequeNumber) {
        const sChequeNumber = oChequeNumber.getValue();
        if (sChequeNumber) {
          aFilters.push(new sap.ui.model.Filter("chequeno", sap.ui.model.FilterOperator.EQ, sChequeNumber));
        }
      }

      const oIssueDateControl = this.byId("IdIssueDate");
      if (oIssueDateControl) {
        const oFromDate = oIssueDateControl.getDateValue();
        const oToDate = oIssueDateControl.getSecondDateValue();

        if (oFromDate && oToDate) {
          const sFromDate = this.formatDate(oFromDate);
          const sToDate = this.formatDate(oToDate);

          aFilters.push(new sap.ui.model.Filter("IssueDate", sap.ui.model.FilterOperator.BT, sFromDate, sToDate));
        } else if (oFromDate) {
          const sFromDate = this.formatDate(oFromDate);
          aFilters.push(new sap.ui.model.Filter("IssueDate", sap.ui.model.FilterOperator.GE, sFromDate));
        } else if (oToDate) {
          const sToDate = this.formatDate(oToDate);
          aFilters.push(new sap.ui.model.Filter("IssueDate", sap.ui.model.FilterOperator.LE, sToDate));
        }
      }

      const oTable = this.byId("chequeReportTable");
      const oBinding = oTable.getBinding("items");

      oBinding.filter(aFilters);


    },

    formatDate: function (date) {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    },

    onClearFiltersReport: function () {
      // Clear all filter controls
      this.byId("companyCodeInput2")?.setSelectedKey("");
      this.byId("customerNoInput2")?.setValue("");
      this.byId("ifscCodeInputId2")?.setValue("");
      this.byId("chequeNumberInput2")?.setValue("");

      // Clear filters on the table
      const oTable = this.byId("chequeReportTable");
      const oBinding = oTable?.getBinding("items");
      if (oBinding) {
        oBinding.filter([]);
      }

      // Optionally reset filter data model (if bound)
      const oFilterBar = this.byId("filterbar2");
      if (oFilterBar?.setFilterData) {
        oFilterBar.setFilterData({});
      }
    },

    onColumnHeaderPress: function (oEvent) {
      var sSortKey = oEvent.getSource().getCustomData()[0].getValue();

      if (!this._oSortPopover) {
        this._oSortPopover = new sap.m.Popover({
          title: "Sort Options",
          contentWidth: "150px",
          content: [
            new sap.m.Text({ id: "columnNameText", text: "" }),
            new sap.m.List({
              items: [
                new sap.m.StandardListItem({
                  title: "Ascending",
                  icon: "sap-icon://sort-ascending",
                  type: "Active",
                  press: function () {
                    this._applySort("asc");
                    this._oSortPopover.close();
                  }.bind(this)
                }),
                new sap.m.StandardListItem({
                  title: "Descending",
                  icon: "sap-icon://sort-descending",
                  type: "Active",
                  press: function () {
                    this._applySort("desc");
                    this._oSortPopover.close();
                  }.bind(this)
                })
              ]
            })
          ],

          placement: sap.m.PlacementType.Bottom,
          afterClose: function () {
            this._sCurrentSortProperty = null;
          }.bind(this)
        });
      }

      // Set column info dynamically
      // this._sCurrentSortProperty = sSortKey;
      // sap.ui.getCore().byId("columnNameText").setText("Sort by: " + sSortKey);
      this._oSortPopover.openBy(oEvent.getSource());  // <== 💥 Opens beside the button
    },

    _applySort: function (direction) {
      var bDescending = (direction === "desc");
      var oTable = this.byId("chequeTable");
      var oBinding = oTable.getBinding("items");
      var oSorter = new sap.ui.model.Sorter(this._sCurrentSortProperty, bDescending);
      oBinding.sort(oSorter);
    },
    onIFSCCodeValueHelp: async function (oEvent) {

      const oSource = oEvent.getSource();
      const oView = this.getView();
      const oODataModel = oView.getModel();
      const viewID = oEvent.getSource().getId().split("---")[1].split("--")[0];
      const oConfig = this.getViewBasedConfig(viewID);
      let companyCode, customerNo;
      if (oConfig.fieldId) {
        companyCode = this.byId(oConfig.fieldId.companyCode)?.getSelectedKey();
        customerNo = this.byId(oConfig.fieldId.customerNo)?.getValue();
      }
      if (!companyCode || !customerNo) {
        MessageBox.warning("Please select Company Code , Customer No");
        return;
      }

      const that = this; // OData V4 model
      that._valueHelpSourceField = oSource.getId().split("--").pop();
      const oBusyDialog = new sap.m.BusyDialog();
      oBusyDialog.open();
      const oContext = oODataModel.bindList("/ZMM_IFSC_CODE_VALUE_HELP");
      let allContexts = [];
      let chunkSize = 100; // Adjust chunk size if needed
      let startIndex = 0;
      let oData;
      const iLength = oContext.getLength();

      let aPartners = [];
      try {
        //  oData = await oContext.requestContexts(0, iLength);
        do {
          oData = await oContext.requestContexts(startIndex, chunkSize);
          allContexts = allContexts.concat(oData);
          startIndex += chunkSize;
        } while (oData.length === chunkSize);
        aPartners = allContexts.map(oCtx => oCtx.getObject());
      } catch (err) {
        console.error("Error fetching value help data:", err);
        return;
      }
      oBusyDialog.close();
      if (this._oCustomerVHDialog) {
        this._oCustomerVHDialog.destroy();
        this._oCustomerVHDialog = null;
      }

      const oJsonModel = new sap.ui.model.json.JSONModel({ results: aPartners });
      const oValueHelpDialog = new sap.ui.comp.valuehelpdialog.ValueHelpDialog({
        title: "Select IFSC Code",
        supportMultiselect: false,
        supportRanges: false,
        basicSearchText: "",
        key: "BankInternalID",
        descriptionKey: "BankName",
        ok: function (oEvent) {
          const oSelected = oEvent.getParameter("tokens")[0];
          if (oSelected) {
            var sIfscCode = oSelected.getKey()
            oSource.setValue(sIfscCode);
            if (that._valueHelpSourceField === 'ifscCode') {
              that._populateBankName(sIfscCode);
            }


          }
          oValueHelpDialog.close();
          oValueHelpDialog.destroy();
        },
        cancel: function () {
          oValueHelpDialog.close();
          oValueHelpDialog.destroy();
        }
      });

      const oColModel = new sap.ui.model.json.JSONModel({
        cols: [
          { label: "Bank Internal ID", template: "BankInternalID" },
          { label: "Bank Name", template: "BankName" }
        ]
      });

      // Get the internal table asynchronously
      oValueHelpDialog.getTableAsync().then(function (oTable) {
        oTable.setModel(oColModel, "columns");
        oTable.setModel(oJsonModel);

        // Detect table type and bind accordingly
        if (oTable.bindItems) {
          oTable.bindItems({
            path: "/results",
            template: new sap.m.ColumnListItem({
              cells: [
                new sap.m.Text({ text: "{BankInternalID}" }),
                new sap.m.Text({ text: "{BankName}" })
              ]
            })
          });
        } else if (oTable.bindRows) {
          oTable.bindRows("/results");
        } else {
          console.error("Unable to bind table — unknown type");
        }
        oTable.addStyleClass("sapUiMediumMarginTop")

        const oSearchField = new sap.m.SearchField({
          placeholder: "Search...",
          liveChange: function (oEvt) {
            var oBinding;
            const sQuery = oEvt.getSource().getValue();
            if (oTable.getBinding("items")) {
              // For sap.m.Table
              oBinding = oTable.getBinding("items");
            } else if (oTable.getBinding("rows")) {
              // For sap.ui.table.Table
              oBinding = oTable.getBinding("rows");
            }

            if (oBinding) {
              const aFilters = [];

              if (sQuery) {
                aFilters.push(
                  new sap.ui.model.Filter({
                    filters: [
                      new sap.ui.model.Filter("BankInternalID", sap.ui.model.FilterOperator.Contains, sQuery),
                      new sap.ui.model.Filter("BankName", sap.ui.model.FilterOperator.Contains, sQuery)
                    ],
                    and: false // This makes it an OR filter
                  })
                );
              }

              oBinding.filter(aFilters);
            }
          }
        });

        const oSubHeader = new sap.m.Toolbar({
          content: [oSearchField]
        });
        oValueHelpDialog.setTitle("Select IFSC Code");

        oValueHelpDialog.setSubHeader(oSubHeader);
        oValueHelpDialog.setSubHeader(oSubHeader);

        oValueHelpDialog.update();
        oValueHelpDialog.open();
      });
    },

    getViewBasedConfig: function (viewID) {
      const fieldMap = {
        "PresentToBank": {
          companyCode: "companyCodeInput",
          customerNo: "customerNoInput",
          ifscCode: "ifscCodeInputId",
          chequeNumber: "chequeNumberInput"

        },
        "BounceCheque": {
          companyCode: "IDcompanyCode",
          customerNo: "IDcustomer",
          ifscCode: "IDifscCode",
          chequeNumber: "IDchequeNo"
        },
        "NewCheque": {
          companyCode: "companyCode",
          customerNo: "customer",
          ifscCode: "ifscCode"
        },
        "ChequeDataChange": {
          companyCode: "IDDcompanyCode",
          customerNo: "IDDcustomer",
          ifscCode: "IDDifscCode",
          chequeNumber: "IDDchequeNo"
        },
        "ChequeReport": {
          companyCode: "companyCodeInput2",
          customerNo: "customerNoInput2",
          ifscCode: "ifscCodeInputId2",
          chequeNumber: "chequeNumberInput2"
        }
      };
      const keyMap = {
        PresentToBank: {
          key: "BankAccount",
          descriptionKey: "BankAccount"
        },
        BounceCheque: {
          key: "HouseBank",
          descriptionKey: "HouseBank"
        }
      };
      // const viewID = oEvent.getSource().getId().split("---")[1].split("--")[0];
      return {
        fieldId: fieldMap[viewID],
        keyInfo: keyMap[viewID] || { key: "", descriptionKey: "" }
      };

    },
    onCustomerNoValueHelp: function (oEvent) {
      const oSource = oEvent.getSource();
      const oView = this.getView();
      const oODataModel = oView.getModel();

      const viewID = oSource.getId().split("---")[1].split("--")[0];
      const oConfig = this.getViewBasedConfig(viewID);
      const companyCode = oConfig.fieldId
        ? this.byId(oConfig.fieldId.companyCode)?.getSelectedKey()
        : null;

      if (!companyCode) {
        MessageBox.warning("Please select Company Code");
        return;
      }

      // Server-side base filter – no client-side .filter() anymore
      const oCompanyFilter = new Filter("CompanyCode", FilterOperator.EQ, companyCode);

      if (this._oCustomerVHDialog) {
        this._oCustomerVHDialog.destroy();
        this._oCustomerVHDialog = null;
      }

      const oValueHelpDialog = new sap.ui.comp.valuehelpdialog.ValueHelpDialog({
        title: "Select Business Partner",
        supportMultiselect: false,
        supportRanges: false,
        key: "BusinessPartner",
        descriptionKey: "BusinessPartnerFullname",
        ok: function (oEvt) {
          const oSelected = oEvt.getParameter("tokens")[0];
          if (oSelected) {
            oSource.setValue(oSelected.getKey());
          }
          oValueHelpDialog.close();
        },
        cancel: function () {
          oValueHelpDialog.close();
        },
        afterClose: function () {
          oValueHelpDialog.destroy();
          this._oCustomerVHDialog = null;
        }.bind(this)
      });

      this._oCustomerVHDialog = oValueHelpDialog;
      oView.addDependent(oValueHelpDialog);

      const oColModel = new JSONModel({
        cols: [
          { label: "Company Code", template: "CompanyCode" },
          { label: "Business Partner", template: "BusinessPartner" },
          { label: "Business Partner Name", template: "BusinessPartnerFullname" }
        ]
      });

      oValueHelpDialog.getTableAsync().then(function (oTable) {
        oTable.setModel(oColModel, "columns");
        oTable.setModel(oODataModel);          // OData V4 model, not a JSONModel

        const oBindingParams = {
          $$operationMode: "Server",           // REQUIRED for filter/sort on a V4 list binding
          $count: true,                        // lets the growing control show the total
          $select: "CompanyCode,BusinessPartner,BusinessPartnerFullname"
        };

        if (oTable.bindItems) {                // sap.m.Table (phone/tablet)
          oTable.setGrowing(true);
          oTable.setGrowingThreshold(50);      // first page = 50 rows
          oTable.setGrowingScrollToLoad(true); // load next page on scroll
          oTable.bindItems({
            path: "/ZMM_BUSINESS_PARTNER_HELP",
            filters: [oCompanyFilter],
            parameters: oBindingParams,
            template: new sap.m.ColumnListItem({
              cells: [
                new sap.m.Text({ text: "{CompanyCode}" }),
                new sap.m.Text({ text: "{BusinessPartner}" }),
                new sap.m.Text({ text: "{BusinessPartnerFullname}" })
              ]
            })
          });
        } else if (oTable.bindRows) {          // sap.ui.table.Table (desktop) – pages natively
          oTable.setThreshold(50);
          oTable.bindRows({
            path: "/ZMM_BUSINESS_PARTNER_HELP",
            filters: [oCompanyFilter],
            parameters: oBindingParams
          });
        }

        oTable.addStyleClass("sapUiMediumMarginTop");

        // Debounced server-side search
        let iSearchTimer;
        const oSearchField = new sap.m.SearchField({
          placeholder: "Search Business Partner...",
          liveChange: function (oEvt) {
            const sQuery = oEvt.getSource().getValue();
            clearTimeout(iSearchTimer);
            iSearchTimer = setTimeout(function () {
              const oBinding = oTable.getBinding("items") || oTable.getBinding("rows");
              if (!oBinding) { return; }

              const aFilters = [oCompanyFilter];
              if (sQuery) {
                aFilters.push(new Filter({
                  filters: [
                    new Filter("BusinessPartner", FilterOperator.Contains, sQuery),
                    new Filter("BusinessPartnerFullname", FilterOperator.Contains, sQuery)
                  ],
                  and: false
                }));
              }
              oBinding.filter(new Filter({ filters: aFilters, and: true }));
            }, 400);
          }
        });

        oValueHelpDialog.setSubHeader(new sap.m.Toolbar({ content: [oSearchField] }));
        oValueHelpDialog.open();
      });
    },

    issueDateChange: function (oEvent) {
      var oDateRangeSelection = oEvent.getSource();
      var oDateRange = oDateRangeSelection.getDateValue();
      var oSecondDateRange = oDateRangeSelection.getSecondDateValue();

      if (oDateRange && oSecondDateRange) {
        console.log("Issue Date From:", oDateRange);
        console.log("Issue Date To:", oSecondDateRange);
      }
    },

    onSalesManNoValueHelp: async function (oEvent) {
      debugger;
      const oSource = oEvent.getSource();
      const oView = this.getView();
      const oODataModel = oView.getModel(); // OData V4 model
      const oBusyDialog = new sap.m.BusyDialog();

      const viewID = oEvent.getSource().getId().split("---")[1].split("--")[0];
      const oConfig = this.getViewBasedConfig(viewID);
      let companyCode;
      // if (oConfig.fieldId) {
      //   companyCode = this.byId(oConfig.fieldId.companyCode)?.getSelectedKey();
      // }
      // if (!companyCode) {
      //   MessageBox.warning("Please select Company Code");
      //   return;
      // }

      oBusyDialog.open();
      const oContext = oODataModel.bindList("/ZMM_SALESMAN_VALUE_HELP");
      var allContexts = [];
      var chunkSize = 100; // Adjust chunk size if needed
      var startIndex = 0;
      var oData;
      var aPartners = [];
      try {

        do {
          oData = await oContext.requestContexts(startIndex, chunkSize);
          allContexts = allContexts.concat(oData);
          startIndex += chunkSize;
        } while (oData.length === chunkSize);


        aPartners = allContexts.map(oCtx => oCtx.getObject());
      } catch (err) {
        console.error("Error fetching value help data:", err);
        return;
      }
      const aFilteredItems = aPartners.filter(item => item.CompanyCode === companyCode);
      // if (!aFilteredItems) {
      //   MessageBox.warning("No records found for " + companyCode);
      //   return;
      // }
      oBusyDialog.close();
      // if (this._oCustomerVHDialog) {
      //   this._oCustomerVHDialog.destroy();
      //   this._oCustomerVHDialog = null;
      // }

      const oJsonModel = new sap.ui.model.json.JSONModel({ results: aPartners });
      const oValueHelpDialog = new sap.ui.comp.valuehelpdialog.ValueHelpDialog({
        title: "Select Salesman ID",
        supportMultiselect: false,
        supportRanges: false,
        basicSearchText: "",
        key: "Supplier",
        descriptionKey: "Supplier",
        ok: function (oEvent) {
          const oSelected = oEvent.getParameter("tokens")[0];
          if (oSelected) {
            oSource.setValue(oSelected.getKey());
          }
          oValueHelpDialog.close();
          oValueHelpDialog.destroy();
        },
        cancel: function () {
          oValueHelpDialog.close();
          oValueHelpDialog.destroy();
        }
      });

      const oColModel = new sap.ui.model.json.JSONModel({
        cols: [
          { label: "Supplier", template: "Supplier" },
          { label: "Supplier Name", template: "SupplierFullName" }
        ]
      });

      // Get the internal table asynchronously
      oValueHelpDialog.getTableAsync().then(function (oTable) {
        oTable.setModel(oColModel, "columns");
        oTable.setModel(oJsonModel);

        // Detect table type and bind accordingly
        if (oTable.bindItems) {
          oTable.bindItems({
            path: "/results",
            template: new sap.m.ColumnListItem({
              cells: [
                new sap.m.Text({ text: "{Supplier}" }),
                new sap.m.Text({ text: "{SupplierFullName}" })
              ]
            })
          });
        } else if (oTable.bindRows) {
          oTable.bindRows("/results");
        } else {
          console.error("Unable to bind table — unknown type");
        }
        oTable.addStyleClass("sapUiMediumMarginTop")
        const oSearchField = new sap.m.SearchField({
          placeholder: "Search...",

          liveChange: function (oEvt) {
            var oBinding;
            const sQuery = oEvt.getSource().getValue();
            if (oTable.getBinding("items")) {
              // For sap.m.Table
              oBinding = oTable.getBinding("items");
            } else if (oTable.getBinding("rows")) {
              // For sap.ui.table.Table
              oBinding = oTable.getBinding("rows");
            }
            if (oBinding) {
              const aFilters = [];

              if (sQuery) {
                aFilters.push(
                  new sap.ui.model.Filter({
                    filters: [
                      new sap.ui.model.Filter("Supplier", sap.ui.model.FilterOperator.Contains, sQuery),
                      new sap.ui.model.Filter("SupplierFullName", sap.ui.model.FilterOperator.Contains, sQuery)
                    ],
                    and: false // This makes it an OR filter
                  })
                );
              }

              oBinding.filter(aFilters);
            }
          }
        });

        const oSubHeader = new sap.m.Toolbar({
          content: [oSearchField]
        });
        // oValueHelpDialog.setTitle("Select Business Partner");

        oValueHelpDialog.setSubHeader(oSubHeader);
        oValueHelpDialog.setSubHeader(oSubHeader);

        // oValueHelpDialog.update();
        oValueHelpDialog.open();
      });
    },
    onOpenBankFormatDialog: async function (oEvent) {
      debugger;

      const oSource = oEvent.getSource();
      const oView = this.getView();
      const oODataModel = oView.getModel(); // OData V4 model
      const oBusyDialog = new sap.m.BusyDialog();
      const viewID = oEvent.getSource().getId().split("---")[1].split("--")[0];
      const oConfig = this.getViewBasedConfig(viewID);
      let companyCode;
      if (oConfig.fieldId) {
        companyCode = this.byId(oConfig.fieldId.companyCode)?.getSelectedKey();
      }
      if (!companyCode) {
        MessageBox.warning("Please select Company Code");
        return;
      }
      const sKey = oConfig.keyInfo.key;
      const sDescriptionKey = oConfig.keyInfo.descriptionKey;
      const oContext = oODataModel.bindList("/ZMM_BANK_FORMAT_VALUE_HELP");
      var allContexts = [];
      var chunkSize = 100; // Adjust chunk size if needed
      var startIndex = 0;
      var oData;
      var aPartners = [];

      try {
        do {
          oData = await oContext.requestContexts(startIndex, chunkSize);
          allContexts = allContexts.concat(oData);
          startIndex += chunkSize;
        } while (oData.length === chunkSize);


        aPartners = allContexts.map(oCtx => oCtx.getObject());
      } catch (err) {
        console.error("Error fetching value help data:", err);
        return;
      }

      const aFilteredItems = aPartners.filter(item => item.CompanyCode === companyCode);
      if (!aFilteredItems) {
        MessageBox.warning("Company records found for " + companyCode);
        return;
      }
      if (this._oCustomerVHDialog) {
        this._oCustomerVHDialog.destroy();
        this._oCustomerVHDialog = null;
      }

      const oJsonModel = new sap.ui.model.json.JSONModel({ results: aFilteredItems });
      const oValueHelpDialog = new sap.ui.comp.valuehelpdialog.ValueHelpDialog({
        title: "Select Bank Account Number",
        supportMultiselect: false,
        supportRanges: false,
        basicSearchText: "",
        key: sKey,
        descriptionKey: sDescriptionKey,
        ok: function (oEvent) {
          const oSelected = oEvent.getParameter("tokens")[0];
          if (oSelected) {
            oSource.setValue(oSelected.getKey());
          }
          oValueHelpDialog.close();
          oValueHelpDialog.destroy();
        },
        cancel: function () {
          oValueHelpDialog.close();
          oValueHelpDialog.destroy();
        }
      });

      const oColModel = new sap.ui.model.json.JSONModel({
        cols: [
          { label: "Company Code", template: "CompanyCode" },
          { label: "House Bank", template: "HouseBank" },
          { label: "Bank Account", template: "BankAccount" },

        ]
      });

      // Get the internal table asynchronously
      oValueHelpDialog.getTableAsync().then(function (oTable) {
        oTable.setModel(oColModel, "columns");
        oTable.setModel(oJsonModel);

        // Detect table type and bind accordingly
        if (oTable.bindItems) {
          oTable.bindItems({
            path: "/results",
            template: new sap.m.ColumnListItem({
              cells: [
                new sap.m.Text({ text: "{CompanyCode}" }),
                new sap.m.Text({ text: "{HouseBank}" }),
                new sap.m.Text({ text: "{BankAccount}" })
              ]
            })
          });
        } else if (oTable.bindRows) {
          oTable.bindRows("/results");
        } else {
          console.error("Unable to bind table — unknown type");
        }
        oTable.addStyleClass("sapUiMediumMarginTop")

        const oSearchField = new sap.m.SearchField({
          placeholder: "Search...",
          liveChange: function (oEvt) {
            var oBinding;
            const sQuery = oEvt.getSource().getValue();
            if (oTable.getBinding("items")) {
              // For sap.m.Table
              oBinding = oTable.getBinding("items");
            } else if (oTable.getBinding("rows")) {
              // For sap.ui.table.Table
              oBinding = oTable.getBinding("rows");
            }

            if (oBinding) {
              const aFilters = [];

              if (sQuery) {
                aFilters.push(
                  new sap.ui.model.Filter({
                    filters: [
                      new sap.ui.model.Filter("CompanyCode", sap.ui.model.FilterOperator.Contains, sQuery),
                      new sap.ui.model.Filter("HouseBank", sap.ui.model.FilterOperator.Contains, sQuery),
                      new sap.ui.model.Filter("BankAccount", sap.ui.model.FilterOperator.Contains, sQuery)
                    ],
                    and: false // This makes it an OR filter
                  })
                );
              }

              oBinding.filter(aFilters);
            }
          }
        });

        const oSubHeader = new sap.m.Toolbar({
          content: [oSearchField]
        });
        oValueHelpDialog.setTitle("Select Bank Account ");

        oValueHelpDialog.setSubHeader(oSubHeader);
        oValueHelpDialog.setSubHeader(oSubHeader);

        // oValueHelpDialog.update();
        oValueHelpDialog.open();
      });
    },
    onOpenChequeNoDialog: async function (oEvent) {

      const oSource = oEvent.getSource();
      const oView = this.getView();
      const oODataModel = oView.getModel(); // OData V4 model
      const oBusyDialog = new sap.m.BusyDialog();
      // oBusyDialog.open();
      const oContext = oODataModel.bindList("/ZMM_CHEQUE_VALUE_HELP");
      const viewID = oEvent.getSource().getId().split("---")[1].split("--")[0];
      const oConfig = this.getViewBasedConfig(viewID);
      const that = this;
      let companyCode, customerNo, ifscCode;
      if (oConfig.fieldId) {
        companyCode = this.byId(oConfig.fieldId.companyCode)?.getSelectedKey();
        customerNo = this.byId(oConfig.fieldId.customerNo)?.getValue();
        ifscCode = this.byId(oConfig.fieldId.ifscCode)?.getValue();

      }
      if (!companyCode || !customerNo) {
        MessageBox.warning("Please select Company Code , Customer No");
        return;
      }

      let allContexts = [];
      let chunkSize = 100; // Adjust chunk size if needed
      let startIndex = 0;
      let oData;


      let aPartners = [];
      try {
        // const oData = await oContext.requestContexts(0, iLength);
        do {
          oData = await oContext.requestContexts(startIndex, chunkSize);
          allContexts = allContexts.concat(oData);
          startIndex += chunkSize;
        } while (oData.length === chunkSize);
        aPartners = allContexts.map(oCtx => oCtx.getObject());
      } catch (err) {
        console.error("Error fetching value help data:", err);
        return;
      }
      // oBusyDialog.close();
      if (this._oCustomerVHDialog) {
        this._oCustomerVHDialog.destroy();
        this._oCustomerVHDialog = null;
      }
      const aFilteredItems = aPartners.filter(item => item.companycode === companyCode && item.customerno === customerNo);

      const oJsonModel = new sap.ui.model.json.JSONModel({ results: aFilteredItems });
      // Present To Bank works on a MultiInput, so several cheques can be picked at once
      const bMultiSelect = !!oSource.getTokens;
      const oValueHelpDialog = new sap.ui.comp.valuehelpdialog.ValueHelpDialog({
        title: "Select Cheque Number",
        supportMultiselect: bMultiSelect,
        supportRanges: false,
        basicSearchText: "",
        key: "chequeno",
        descriptionKey: "chequeno",
        ok: function (oEvent) {
          try {
            const aSelected = oEvent.getParameter("tokens") || [];
            const oIfscField = oConfig.fieldId && oConfig.fieldId.ifscCode
              ? that.byId(oConfig.fieldId.ifscCode)
              : null;

            if (bMultiSelect) {
              oSource.removeAllTokens();
              aSelected.forEach(function (oToken) {
                oSource.addToken(new sap.m.Token({
                  key: oToken.getKey(),
                  text: oToken.getKey()
                }));
              });
              oSource.setValue("");
              // Only derive the IFSC code when the picked cheques agree on one
              if (oIfscField) {
                const aIfsc = aSelected
                  .map(function (oToken) {
                    const oRow = oToken.data("row");
                    return oRow && oRow.ifsccode;
                  })
                  .filter(Boolean);
                const bSameIfsc = aIfsc.length > 0 && aIfsc.every(function (s) { return s === aIfsc[0]; });
                if (bSameIfsc) {
                  oIfscField.setValue(aIfsc[0]);
                }
              }
            } else {
              const oSelected = aSelected[0];
              if (oSelected) {
                oSource.setValue(oSelected.getKey());
                const selectedObj = oSelected.data("row");
                if (selectedObj && oIfscField) {
                  oIfscField.setValue(selectedObj.ifsccode);
                }
              }
            }
          } catch (e) {
            console.error("Error applying selected cheque number:", e);
          }
          oValueHelpDialog.close();
          oValueHelpDialog.destroy();
        },
        cancel: function () {
          oValueHelpDialog.close();
          oValueHelpDialog.destroy();
        }
      });

      // Pre-fill the dialog with what is already selected in the MultiInput
      if (bMultiSelect) {
        oValueHelpDialog.setTokens(oSource.getTokens().map(function (oToken) {
          return new sap.m.Token({ key: oToken.getKey(), text: oToken.getText() });
        }));
      }

      const oColModel = new sap.ui.model.json.JSONModel({
        cols: [
          { label: "Company Code", template: "companycode" },
          { label: "Customer No", template: "customerno" },
          { label: "IFSC Code", template: "ifsccode" },
          { label: "Cheque No", template: "chequeno" },


        ]
      });

      // Get the internal table asynchronously
      oValueHelpDialog.getTableAsync().then(function (oTable) {
        oTable.setModel(oColModel, "columns");
        oTable.setModel(oJsonModel);

        // Detect table type and bind accordingly
        if (oTable.bindItems) {
          oTable.bindItems({
            path: "/results",
            template: new sap.m.ColumnListItem({
              cells: [
                new sap.m.Text({ text: "{companycode}" }),
                new sap.m.Text({ text: "{customerno}" }),
                new sap.m.Text({ text: "{ifsccode}" }),
                new sap.m.Text({ text: "{chequeno}" })
              ]
            })
          });
        } else if (oTable.bindRows) {
          oTable.bindRows("/results");
        } else {
          console.error("Unable to bind table — unknown type");
        }
        oTable.addStyleClass("sapUiMediumMarginTop")

        const oSearchField = new sap.m.SearchField({
          placeholder: "Search...",
          liveChange: function (oEvt) {
            var oBinding;
            const sQuery = oEvt.getSource().getValue();
            if (oTable.getBinding("items")) {
              // For sap.m.Table
              oBinding = oTable.getBinding("items");
            } else if (oTable.getBinding("rows")) {
              // For sap.ui.table.Table
              oBinding = oTable.getBinding("rows");
            }

            if (oBinding) {
              const aFilters = [];

              if (sQuery) {
                aFilters.push(
                  new sap.ui.model.Filter({
                    filters: [
                      new sap.ui.model.Filter("companycode", sap.ui.model.FilterOperator.Contains, sQuery),
                      new sap.ui.model.Filter("customerno", sap.ui.model.FilterOperator.Contains, sQuery),
                      new sap.ui.model.Filter("ifsccode", sap.ui.model.FilterOperator.Contains, sQuery),
                      new sap.ui.model.Filter("chequeno", sap.ui.model.FilterOperator.Contains, sQuery)

                    ],
                    and: false // This makes it an OR filter
                  })
                );
              }

              oBinding.filter(aFilters);
            }
          }
        });

        const oSubHeader = new sap.m.Toolbar({
          content: [oSearchField]
        });
        oValueHelpDialog.setTitle("Select Cheque Number ");

        oValueHelpDialog.setSubHeader(oSubHeader);
        oValueHelpDialog.setSubHeader(oSubHeader);

        // oValueHelpDialog.update();
        oValueHelpDialog.open();
      });
    },
    handleSortButtonPressed: function (oEvent) {

      debugger;
      if (!this._oSortDialog) {
        this._oSortDialog = new sap.m.ViewSettingsDialog({
          title: "Sort",
          confirm: this.onSortConfirm.bind(this),
          cancel: this.onSortCancel.bind(this),
          sortItems: [
            new sap.m.ViewSettingsItem({
              key: "Companycode",
              text: "Company Code",
              selected: true
            }),
            new sap.m.ViewSettingsItem({
              key: "Customerno",
              text: "Customer No"
            }),
            new sap.m.ViewSettingsItem({
              key: "Ifsccode",
              text: "IFSC CODE"
            }),
            new sap.m.ViewSettingsItem({
              key: "BankName",
              text: "Bank Name"
            }),
            new sap.m.ViewSettingsItem({
              key: "Chequeno",
              text: "Cheque No"
            })
          ]
        });
      }

      this._oSortDialog.open();
    },
    /**
     * Present To Bank: exports the cheque table to Excel.
     * Exports the retained selection when there is one, otherwise all rows
     * currently bound to the table (i.e. respecting the active filters).
     */
    onExportPresentToBankTable: function () {
      var oTable = this.byId("chequeTable");
      var oBinding = oTable && oTable.getBinding("items");

      if (!oBinding) {
        sap.m.MessageToast.show("No data available to export");
        return;
      }

      var aCols = [
        { label: "Company Code", property: "Companycode", type: EdmType.String },
        { label: "IFSC Code", property: "Ifsccode", type: EdmType.String },
        { label: "Customer No", property: "Customerno", type: EdmType.String },
        { label: "Bank Name", property: "BankName", type: EdmType.String },
        { label: "Cheque No", property: "Chequeno", type: EdmType.String },
        { label: "Cheque Received Date", property: "Issuedate", type: EdmType.String },
        { label: "Reason Code", property: "ReasonCode", type: EdmType.String },
        { label: "Amount", property: "Amount", type: EdmType.Number, scale: 2 }
      ];

      // Prefer the sticky selection basket so the export matches what the user
      // is about to present to the bank.
      var aSelected = this._getSelectedCheques();
      var oDataSource = aSelected.length ? aSelected : oBinding;

      var oSheet = new Spreadsheet({
        workbook: { columns: aCols },
        dataSource: oDataSource,
        fileName: "PresentToBank.xlsx",
        worker: false
      });

      oSheet.build()
        .catch(function (oError) {
          console.error("Excel export failed", oError);
          sap.m.MessageToast.show("Excel export failed");
        })
        .finally(function () {
          oSheet.destroy();
        });
    },

    onExportToExcel: function () {
      var oTable = this.byId("chequeReportTable");
      var oBinding = oTable.getBinding("items");

      if (!oBinding) {
        sap.m.MessageToast.show("No data available to export");
        return;
      }

      var aCols = [
        { label: "Company Code", property: "Companycode", type: EdmType.String },
        { label: "Company Name", property: "companyname", type: EdmType.String },
        { label: "Customer No", property: "customerno", type: EdmType.String },
        { label: "Customer Name", property: "Customername", type: EdmType.String },
        { label: "Cheque No", property: "chequeno", type: EdmType.String },
        { label: "Salesman ID", property: "salesmanid", type: EdmType.String },
        { label: "Salesman Name", property: "salemanname", type: EdmType.String },
        { label: "Issue Date", property: "IssueDate", type: EdmType.String },
        { label: "Value Date", property: "valuedate", type: EdmType.String },
        { label: "Amount", property: "amount", type: EdmType.Number, scale: 2 },
        { label: "Reason Code", property: "reasoncode", type: EdmType.String },
        { label: "Remark", property: "remark", type: EdmType.String }
      ];

      var oSettings = {
        workbook: {
          columns: aCols,
          hierarchyLevel: "Level"
        },
        dataSource: oBinding,           // exports the bound data, respecting current filters
        fileName: "ChequeReport.xlsx",
        worker: false                    // set true only if not using a custom data source
      };

      var oSheet = new Spreadsheet(oSettings);
      oSheet.build().finally(function () {
        oSheet.destroy();
      });
    },

    handleSortButtonPressedReport: function (oEvent) {

      debugger;
      if (!this._oSortDialog) {
        this._oSortDialog = new sap.m.ViewSettingsDialog({
          title: "Sort",
          confirm: this.onSortConfirmReport.bind(this),
          cancel: this.onSortCancel.bind(this),
          sortItems: [
            new sap.m.ViewSettingsItem({
              key: "Companycode",
              text: "Company Code",
              selected: true
            }),
            new sap.m.ViewSettingsItem({
              key: "customerno",
              text: "Customer No"
            }),
            new sap.m.ViewSettingsItem({
              key: "ifsccode",
              text: "IFSC CODE"
            }),
            new sap.m.ViewSettingsItem({
              key: "chequeno",
              text: "Cheque No"
            }),
            new sap.m.ViewSettingsItem({
              key: "salesmanid",
              text: "Salesman ID"
            }),
            new sap.m.ViewSettingsItem({
              key: "amount",
              text: "Amount"
            }),
            new sap.m.ViewSettingsItem({
              key: "companyname",
              text: "Company Name"
            }),
            new sap.m.ViewSettingsItem({
              key: "Customername",
              text: "Customer Name"
            }), new sap.m.ViewSettingsItem({
              key: "salemanname",
              text: "saleman Name"
            })
          ]
        });
      }

      this._oSortDialog.open();
    },
    onSortConfirm: function (oEvent) {
      var oTable = this.byId("chequeTable")// Replace with your actual table ID
      var oBinding = oTable.getBinding("items");

      var oSortItem = oEvent.getParameter("sortItem");
      var bDescending = oEvent.getParameter("sortDescending");

      var sSortKey = oSortItem.getKey();

      var oSorter = new sap.ui.model.Sorter(sSortKey, bDescending);
      oBinding.sort(oSorter);
    },
    onSortConfirmReport: function (oEvent) {
      var oTable = this.byId("chequeReportTable")// Replace with your actual table ID
      var oBinding = oTable.getBinding("items");

      var oSortItem = oEvent.getParameter("sortItem");
      var bDescending = oEvent.getParameter("sortDescending");

      var sSortKey = oSortItem.getKey();

      var oSorter = new sap.ui.model.Sorter(sSortKey, bDescending);
      oBinding.sort(oSorter);
    },

    onSortCancel: function () {
      // You can show a message or leave it empty
      sap.m.MessageToast.show("Sorting canceled");
    },
    onOpenValueHelpCustomerTyping: function (oEvent) {
      if (this._bValueHelpOpened) return;

      this._bValueHelpOpened = true;

      // Clear input and open value help
      oEvent.getSource().setValue("");
      this.onCustomerNoValueHelp(oEvent);

      // Reset flag after short delay
      setTimeout(() => { this._bValueHelpOpened = false; }, 500);
    },

    onOpenValueHelpIFSCTyping: function (oEvent) {
      if (this._bValueHelpOpened) return;

      this._bValueHelpOpened = true;

      // Clear input and open value help
      oEvent.getSource().setValue("");
      this.onIFSCCodeValueHelp(oEvent);

      // Reset flag after short delay
      setTimeout(() => { this._bValueHelpOpened = false; }, 500);
    },
    onOpenValueHelpChequeTyping: function (oEvent) {
      if (this._bValueHelpOpened) return;

      this._bValueHelpOpened = true;

      // Clear input and open value help
      oEvent.getSource().setValue("");
      this.onOpenChequeNoDialog(oEvent);

      // Reset flag after short delay
      setTimeout(() => { this._bValueHelpOpened = false; }, 500);
    },
    onOpenValueHelpSalesTyping: function (oEvent) {
      if (this._bValueHelpOpened) return;

      this._bValueHelpOpened = true;

      // Clear input and open value help
      oEvent.getSource().setValue("");
      this.onSalesManNoValueHelp(oEvent);

      // Reset flag after short delay
      setTimeout(() => { this._bValueHelpOpened = false; }, 500);
    },
    onOpenValueHelpBankTyping: function (oEvent) {
      if (this._bValueHelpOpened) return;

      this._bValueHelpOpened = true;

      // Clear input and open value help
      oEvent.getSource().setValue("");
      this.onOpenBankFormatDialog(oEvent);

      // Reset flag after short delay
      setTimeout(() => { this._bValueHelpOpened = false; }, 500);
    }







  });
});