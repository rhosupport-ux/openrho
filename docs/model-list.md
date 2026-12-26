# The list of models

An installed OpenRho asks models.rhobear.ai for a newer list of models and their prices when it starts and once a day.
The request carries no account and no ID. Like any request on the web it shows your IP address, and it says it comes
from OpenRho. Without a usable answer OpenRho keeps the last list it took, or the one it shipped with.

Turn it off in Settings, General, "Keep the model list up to date", or with `"model_list_updates": false` in your own
settings file, in the file or text given by `OPENRHO_CONFIG` or `OPENRHO_CONFIG_CONTENT`, or in your organization's
system settings folder. Off in any one of these is off: nothing is asked, and the shipped list is used. A settings file
inside a project folder does not count. The Settings switch shows what your own settings file says.

A downloaded list can add models and change their names, prices, limits and what they can do. It cannot change the
address your key is sent to, or put a header or a message of its own into a request. A model that shipped with the app
keeps its name and what it asks for. A new model's name is told to the model itself, so it is taken only when it is one
short line that says little beyond the model's ID; otherwise the ID is shown. A new provider, a new address or a new
kind of request arrives with an update of the app. The prices you see come from the list; your provider does the
charging.

A list that is broken, larger than 40 MB or has less than half of what shipped is not taken. The list is not signed: it
is as trustworthy as models.rhobear.ai and the catalog it is made from.

If you name your own catalog with `OPENRHO_MODELS_URL` or `OPENRHO_MODELS_PATH`, that is used instead and these
limits do not apply to it.
