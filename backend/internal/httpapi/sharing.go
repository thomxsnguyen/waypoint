package httpapi

import "net/http"

func (a *API) registerSharing(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/trips/{trip}/sharing", a.protected(a.sharing))
	mux.HandleFunc("POST /api/v1/trips/{trip}/invites", a.protected(a.invite))
	mux.HandleFunc("DELETE /api/v1/trips/{trip}/invites/{invite}", a.protected(a.revokeInvite))
	mux.HandleFunc("POST /api/v1/trip-invites/accept", a.protected(a.acceptInvite))
	mux.HandleFunc("PATCH /api/v1/trips/{trip}/members/{member}", a.protected(a.changeMember))
	mux.HandleFunc("DELETE /api/v1/trips/{trip}/members/{member}", a.protected(a.changeMember))
}
func (a *API) sharing(w http.ResponseWriter, r *http.Request) error {
	data, err := a.Store.Sharing(r.Context(), user(r), r.PathValue("trip"))
	if err == nil {
		write(w, 200, data)
	}
	return err
}
func (a *API) invite(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Role string `json:"role"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	data, err := a.Store.CreateInvite(r.Context(), user(r), r.PathValue("trip"), in.Role)
	if err == nil {
		write(w, 201, data)
	}
	return err
}
func (a *API) revokeInvite(w http.ResponseWriter, r *http.Request) error {
	err := a.Store.RevokeInvite(r.Context(), user(r), r.PathValue("trip"), r.PathValue("invite"))
	if err == nil {
		write(w, 204, nil)
	}
	return err
}
func (a *API) acceptInvite(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Token string `json:"token"`
		Name  string `json:"display_name"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	data, err := a.Store.AcceptInvite(r.Context(), user(r), in.Token, in.Name)
	if err == nil {
		a.publishTrip(r.Context(), data.TripID)
		write(w, 200, data)
	}
	return err
}
func (a *API) changeMember(w http.ResponseWriter, r *http.Request) error {
	var role *string
	if r.Method == http.MethodPatch {
		var in struct {
			Role string `json:"role"`
		}
		if err := decode(w, r, &in); err != nil {
			return err
		}
		role = &in.Role
	}
	err := a.Store.ChangeMember(r.Context(), user(r), r.PathValue("trip"), r.PathValue("member"), role)
	if err == nil {
		a.publishTrip(r.Context(), r.PathValue("trip"))
		write(w, 204, nil)
	}
	return err
}
