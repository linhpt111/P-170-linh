import React from "react";

export function DatabaseForm({ values, setValues, connector }) {
  return (
    <div className="form-grid">
      <ReadOnlyField label="Connector" value={connector.title} />
      <ReadOnlyField label="Engine" value={values.type || connector.backendType || "adapter required"} />
      <FormField label="Host" value={values.host} onChange={(value) => setValues({ ...values, host: value })} />
      <FormField label="Port" type="number" value={values.port} onChange={(value) => setValues({ ...values, port: value })} />
      <FormField label="Database (optional)" value={values.database} onChange={(value) => setValues({ ...values, database: value })} />
      <FormField label="Username" value={values.username} onChange={(value) => setValues({ ...values, username: value })} />
      {values.authType === "username_password" ? (
        <FormField label="Password" type="password" value={values.password} onChange={(value) => setValues({ ...values, password: value })} />
      ) : null}
      <label>Auth type
        <select value={values.authType} onChange={(event) => setValues({ ...values, authType: event.target.value })}>
          <option value="username_password">Username/password</option>
          <option value="azure_ad_token">Azure AD token</option>
          <option value="aws_iam">AWS IAM</option>
          <option value="gcp_service_account">GCP IAM token</option>
        </select>
      </label>
      {(values.authType === "azure_ad_token" || values.authType === "gcp_service_account") ? (
        <FormField label="Access token" type="password" value={values.accessToken || ""} onChange={(value) => setValues({ ...values, accessToken: value })} />
      ) : null}
      {values.authType === "aws_iam" ? (
        <FormField label="AWS region" value={values.awsRegion || ""} onChange={(value) => setValues({ ...values, awsRegion: value })} />
      ) : null}
      {values.type === "postgresql" ? (
        <label>SSL mode
          <select value={values.sslMode || "require"} onChange={(event) => setValues({ ...values, sslMode: event.target.value })}>
            <option value="require">Require TLS</option>
            <option value="verify-full">Verify TLS certificate</option>
          </select>
        </label>
      ) : null}
      <FormField label="Driver" value={values.driver} onChange={(value) => setValues({ ...values, driver: value })} />
    </div>
  );
}

function FormField({ label, type = "text", value, onChange }) {
  return (
    <label>
      {label}
      <input
        type={type}
        value={value}
        autoComplete={type === "password" ? "new-password" : "off"}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function ReadOnlyField({ label, value }) {
  return (
    <label>
      {label}
      <input value={value} readOnly disabled />
    </label>
  );
}
