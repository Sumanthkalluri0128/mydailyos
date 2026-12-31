// The "Personal Information" card of the profile page. Split out of ProfilePage.jsx; it gets everything it needs as props.


export function PersonalInfoCard(props) {
  const { form, handleChange } = props;
  return (
    <>
    <div className="card">

      <h2>Personal Information</h2>

      <label>
        Name
      </label>

      <input
        type="text"
        name="name"
        value={form.name}
        onChange={handleChange}
        placeholder="Your name"
      />

      <label>
        Date of birth
      </label>

      <input
        type="date"
        name="dateOfBirth"
        max={new Date().toISOString().slice(0, 10)}
        value={form.dateOfBirth}
        onChange={handleChange}
      />
      {!form.dateOfBirth && form.age ? <small>Saved age: {form.age}. Add your date of birth so it stays right.</small> : null}

      <label>
        Sex
      </label>

      <select
        name="sex"
        value={form.sex}
        onChange={handleChange}
      >
        <option value="">
          Select
        </option>

        <option value="male">
          Male
        </option>

        <option value="female">
          Female
        </option>

        <option value="other">
          Other
        </option>
      </select>

    </div>
    </>
  );
}
